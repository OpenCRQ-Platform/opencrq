/**
 * Keeps an organization project board in step with the issues and pull requests it tracks, and a
 * closed issue labelled from its close reason. Every rule reads GitHub's current state and is
 * idempotent, so one pass serves the reaction to an event and the periodic reconciliation alike.
 *
 *   node .github/scripts/project-sync.mjs --project <org>/<number> [--dry-run]
 *     --issue <owner>/<repo>#<n>   an issue, repeatable
 *     --pr <owner>/<repo>#<n>      the issues of that repository the pull request closes or is part
 *                                  of, repeatable
 *     --all --repo <owner>/<repo>  every item of the board from these repositories, and their open
 *                                  issues missing from it; --repo is repeatable. Also deletes every
 *                                  pull request card of the board the token can read
 *     --docs <owner>/<repo>        the open issues of the documentation repository that concern
 *                                  OpenCRQ, added to the board in Inbox; repeatable
 *
 * The token is read from GH_TOKEN or GITHUB_TOKEN. `--dry-run` prints the changes and writes nothing.
 * PR_PREVIOUS_BODY, the body a pull request had before an edit, adds the issues it no longer links.
 *
 * A pull request is linked to an issue when it closes it, or when its body says `Part of #n`: every
 * chunk of a change split into several pull requests but the last, which closes the issue. Both are
 * read on GitHub's own rendering of the body, so never inside code.
 */
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const STATUS = {
  inbox: 'Inbox',
  backlog: 'Backlog',
  todo: 'Todo',
  inProgress: 'In progress',
  inReview: 'In review',
  toDemo: 'To demo',
  done: 'Done',
};

export const TRIAGE_LABEL = 'needs triage';

/** The label a closed issue carries, by the close reason GitHub records. */
export const CLOSING_LABELS = { COMPLETED: 'solved', NOT_PLANNED: 'wontfix', DUPLICATE: 'duplicate' };

/**
 * The closing labels to add to and remove from an issue: a reopened one carries none, a closed one
 * the label of its close reason, unless it already carries one of them, which a person may have
 * chosen over the reason GitHub recorded. An issue never closed keeps the one a triager put on it
 * before closing it.
 */
export const closingLabels = (issue) => {
  const carried = Object.values(CLOSING_LABELS).filter((label) => issue.labels.includes(label));
  if (issue.state === 'OPEN') {
    return { addLabels: [], removeLabels: issue.stateReason === 'REOPENED' ? carried : [] };
  }
  const label = CLOSING_LABELS[issue.stateReason];
  return { addLabels: label && carried.length === 0 ? [label] : [], removeLabels: [] };
};

export const DOCS_FACTORY = 'filigran-docs-factory';

/**
 * Whether an issue of the documentation repository concerns OpenCRQ: a reader's feedback sent from
 * an OpenCRQ page, whose form writes the page's product on the `**Version:**` line, or the factory's
 * issue following the documentation of an OpenCRQ release. An issue about OpenCRQ filed from
 * another product's page carries neither, and is added by hand.
 */
export const concernsOpenCrq = ({ title, body, author }) =>
  /^\*\*Version:\*\*\s*OpenCRQ\b/m.test(body ?? '') ||
  (author?.login === DOCS_FACTORY && /^Documentation of opencrq\b/i.test(title ?? ''));

const CLOSING_REFERENCE = new RegExp(
  String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+` +
    String.raw`(?:(?:([\w.-]+\/[\w.-]+))?#|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/)(\d+)\b`,
  'gi',
);

const PART_OF_REFERENCE = /\bpart of #(\d+)\b/gi;

// GitHub reads no reference inside code, nor inside an HTML comment, which the pull request
// template's guidance is and which itself says "Closes #123". Its own renderer drops the comments
// and wraps the code in `pre` or `code`, so no Markdown is parsed here.
const CODE = /<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>/g;
const TAG = /<[^>]*>/g;

// Neither a word character nor a space, so no number or keyword reads across removed code.
const REMOVED_CODE = '\u0000';

/**
 * The issue numbers of `repo` a pull request body closes with a keyword, and those it says it is
 * part of. The body is rendered by GitHub, one API call, only when its raw text holds a candidate.
 */
export const linkedNumbers = async (gh, repo, body) => {
  if (!body || (body.search(CLOSING_REFERENCE) === -1 && body.search(PART_OF_REFERENCE) === -1)) {
    return { closing: [], partOf: [] };
  }
  const text = (await gh.markdown(body, repo)).replace(CODE, REMOVED_CODE).replace(TAG, '');
  const closing = new Set();
  for (const [, shorthandRepo, urlRepo, number] of text.matchAll(CLOSING_REFERENCE)) {
    const target = shorthandRepo ?? urlRepo;
    if (!target || target.toLowerCase() === repo.toLowerCase()) {
      closing.add(Number(number));
    }
  }
  const partOf = new Set([...text.matchAll(PART_OF_REFERENCE)].map(([, number]) => Number(number)));
  return { closing: [...closing], partOf: [...partOf] };
};

/**
 * What the board should look like for one issue.
 *
 * `issue.pullRequests` are the pull requests linked to it, closed and merged ones included, with
 * `partOf` set on a chunk, and `issue.closedByMergedPr` the author of the merged pull request that
 * closed it, if one did. `item` is the issue's card on the board, absent when it has none.
 * `unlinked` says that the pull request of this run used to link the issue and no longer does. A
 * `status` of null leaves the card where it is. A closed issue without a card, or with an archived
 * one, keeps it that way and only gets its closing label.
 */
export const decide = (issue, item, { unlinked = false } = {}) => {
  const open = issue.state === 'OPEN';
  const labels = closingLabels(issue);
  if (!open && (!item || item.archived)) {
    return { add: false, unarchive: false, status: null, removeLabel: false, assign: null, ...labels };
  }

  const current = item?.status ?? null;
  const openPrs = issue.pullRequests.filter((pr) => pr.state === 'OPEN').sort((a, b) => a.number - b.number);
  let target = current;

  if (open) {
    if (openPrs.some((pr) => !pr.isDraft)) {
      target = STATUS.inReview;
    } else if (openPrs.length > 0) {
      target = STATUS.inProgress;
    } else if (current === STATUS.toDemo || current === STATUS.done) {
      target = STATUS.todo;
    } else if (current === STATUS.inProgress || current === STATUS.inReview) {
      if (issue.pullRequests.some((pr) => pr.partOf && pr.state === 'MERGED')) {
        target = STATUS.inProgress;
      } else if (
        current === STATUS.inReview ||
        unlinked ||
        issue.pullRequests.some((pr) => pr.state === 'CLOSED')
      ) {
        target = STATUS.todo;
      }
    } else if (current === null) {
      target = STATUS.inbox;
    }
  } else if (issue.closedByMergedPr) {
    target = current === STATUS.done ? STATUS.done : STATUS.toDemo;
  } else {
    target = STATUS.done;
  }

  let assign = null;
  if (issue.assignees.length === 0) {
    const author = open
      ? openPrs.find((pr) => pr.author?.type === 'User')?.author
      : target === STATUS.toDemo
        ? issue.closedByMergedPr
        : null;
    if (author?.type === 'User') {
      assign = author.login;
    }
  }

  return {
    add: !item,
    unarchive: Boolean(item?.archived),
    status: target === current ? null : target,
    removeLabel: issue.labels.includes(TRIAGE_LABEL) && target !== STATUS.inbox,
    assign,
    ...labels,
  };
};

const LINKED_PR = 'fragment LinkedPr on PullRequest { number state isDraft author { __typename login } }';

const CLOSING_PRS = `closedByPullRequestsReferences(first: 100, after: $closingAfter, includeClosedPrs: true) {
  pageInfo { hasNextPage endCursor }
  nodes { ...LinkedPr }
}`;

// A `Part of` chunk only shows up on the issue as a cross-reference, which a plain mention also
// leaves and which outlives an edit that drops the reference: the source's current body decides.
const REFERENCING_PRS = `references: timelineItems(first: 100, after: $referencesAfter, itemTypes: [CROSS_REFERENCED_EVENT]) {
  pageInfo { hasNextPage endCursor }
  nodes {
    ... on CrossReferencedEvent {
      source { __typename ... on PullRequest { ...LinkedPr body repository { nameWithOwner } } }
    }
  }
}`;

const ISSUE_QUERY = `query($owner: String!, $name: String!, $number: Int!, $closingAfter: String, $referencesAfter: String) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      id
      state
      stateReason
      assignees(first: 10) { nodes { login } }
      labels(first: 50) { nodes { id name } }
      ${CLOSING_PRS}
      ${REFERENCING_PRS}
      closed: timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
        nodes { ... on ClosedEvent { closer { __typename ... on PullRequest { merged author { __typename login } } } } }
      }
      projectItems(first: 20, includeArchived: true) {
        nodes {
          id
          isArchived
          project { id }
          fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        }
      }
    }
  }
}
${LINKED_PR}`;

const ISSUE_CLOSING_PRS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $closingAfter: String) {
  repository(owner: $owner, name: $name) { issue(number: $number) { ${CLOSING_PRS} } }
}
${LINKED_PR}`;

const ISSUE_REFERENCING_PRS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $referencesAfter: String) {
  repository(owner: $owner, name: $name) { issue(number: $number) { ${REFERENCING_PRS} } }
}
${LINKED_PR}`;

const PROJECT_QUERY =`query($org: String!, $number: Int!) {
  organization(login: $org) {
    projectV2(number: $number) {
      id
      field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
    }
  }
}`;

const PROJECT_ITEMS_QUERY = `query($id: ID!, $after: String) {
  node(id: $id) {
    ... on ProjectV2 {
      items(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { content { ... on Issue { number repository { nameWithOwner } } } }
      }
    }
  }
}`;

// An issue of another organization does not list its card on this board, and adding it again
// unarchives an archived card: only the board's own list, archived cards included, tells.
const BOARD_CARDS_QUERY = `query($id: ID!, $after: String) {
  node(id: $id) {
    ... on ProjectV2 {
      items(first: 100, after: $after, archivedStates: [ARCHIVED, NOT_ARCHIVED]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          type
          isArchived
          fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          content {
            ... on Issue { number repository { nameWithOwner } }
            ... on PullRequest { number repository { nameWithOwner } }
          }
        }
      }
    }
  }
}`;

const DOCS_ISSUES_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 50, after: $after, states: OPEN) {
      pageInfo { hasNextPage endCursor }
      nodes { id number title body author { login } }
    }
  }
}`;

const OPEN_ISSUES_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 100, after: $after, states: OPEN) {
      pageInfo { hasNextPage endCursor }
      nodes { number }
    }
  }
}`;

const PR_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      body
      closingIssuesReferences(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { number repository { nameWithOwner } }
      }
    }
  }
}`;

export const client = (token) => {
  const send = (url, init) =>
    fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
    });
  const request = async (url, init) => {
    const response = await send(url, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`${init.method ?? 'GET'} ${url}: HTTP ${response.status} ${body.message ?? ''}`.trim());
    }
    return body;
  };
  return {
    graphql: async (query, variables) => {
      const body = await request('https://api.github.com/graphql', {
        method: 'POST',
        body: JSON.stringify({ query, variables }),
      });
      if (body.errors?.length) {
        throw Object.assign(new Error(body.errors.map((error) => error.message).join('; ')), { errors: body.errors });
      }
      return body.data;
    },
    markdown: async (text, repo) => {
      const response = await send('https://api.github.com/markdown', {
        method: 'POST',
        body: JSON.stringify({ text, mode: 'gfm', context: repo }),
      });
      if (!response.ok) {
        throw new Error(`POST markdown: HTTP ${response.status}`);
      }
      return response.text();
    },
    rest: (method, path, payload) =>
      request(`https://api.github.com/${path}`, { method, body: JSON.stringify(payload) }),
    canAssign: async (repo, login) => {
      const response = await send(`https://api.github.com/repos/${repo}/assignees/${login}`, { method: 'GET' });
      if (response.status !== 204 && response.status !== 404) {
        throw new Error(`GET repos/${repo}/assignees/${login}: HTTP ${response.status}`);
      }
      return response.status === 204;
    },
  };
};

const splitRepo = (repo) => {
  const [owner, name] = repo.split('/');
  return { owner, name };
};

const parseRef = (ref) => {
  const match = ref.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
  if (!match) {
    throw new Error(`Not an <owner>/<repo>#<n> reference: ${ref}`);
  }
  return { repo: match[1], number: Number(match[2]) };
};

/** Every node of a connection, from `page` (the first one, already read) or from the start. */
const paginate = async (gh, query, variables, pick, { cursor = 'after', page = null } = {}) => {
  const nodes = [];
  let current = page ?? pick(await gh.graphql(query, { ...variables, [cursor]: null }));
  nodes.push(...current.nodes);
  while (current.pageInfo.hasNextPage) {
    current = pick(await gh.graphql(query, { ...variables, [cursor]: current.pageInfo.endCursor }));
    nodes.push(...current.nodes);
  }
  return nodes;
};

const author = (node) => (node ? { login: node.login, type: node.__typename } : null);

const linkedPr = (pr, partOf) => ({
  number: pr.number,
  state: pr.state,
  isDraft: pr.isDraft,
  author: author(pr.author),
  partOf,
});

// GitHub answers a number that is no issue of the repository, a pull request's included, with
// a NOT_FOUND error on the issue rather than a null issue alone.
const isMissingIssue = (error) =>
  error.errors?.length > 0 &&
  error.errors.every((entry) => entry.type === 'NOT_FOUND' && entry.path?.join('.') === 'repository.issue');

export const readIssue = async (gh, project, repo, number) => {
  const variables = { ...splitRepo(repo), number };
  let data;
  try {
    data = await gh.graphql(ISSUE_QUERY, variables);
  } catch (error) {
    if (isMissingIssue(error)) {
      return null;
    }
    throw error;
  }
  const node = data.repository.issue;
  const closing = await paginate(
    gh,
    ISSUE_CLOSING_PRS_QUERY,
    variables,
    (next) => next.repository.issue.closedByPullRequestsReferences,
    { cursor: 'closingAfter', page: node.closedByPullRequestsReferences },
  );
  const references = await paginate(
    gh,
    ISSUE_REFERENCING_PRS_QUERY,
    variables,
    (next) => next.repository.issue.references,
    { cursor: 'referencesAfter', page: node.references },
  );
  const pullRequests = new Map(closing.map((pr) => [pr.number, linkedPr(pr, false)]));
  // The template's guidance quotes "Part of #123": only a body naming this very issue is rendered.
  const namesIssue = new RegExp(String.raw`\bpart of #${number}\b`, 'i');
  for (const { source } of references) {
    if (
      source?.__typename === 'PullRequest' &&
      source.repository.nameWithOwner.toLowerCase() === repo.toLowerCase() &&
      !pullRequests.has(source.number) &&
      namesIssue.test(source.body ?? '') &&
      (await linkedNumbers(gh, repo, source.body)).partOf.includes(number)
    ) {
      pullRequests.set(source.number, linkedPr(source, true));
    }
  }
  const closer = node.closed.nodes[0]?.closer;
  const card = node.projectItems.nodes.find((projectItem) => projectItem.project.id === project.id);
  return {
    issue: {
      id: node.id,
      state: node.state,
      stateReason: node.stateReason,
      assignees: node.assignees.nodes.map((assignee) => assignee.login),
      labels: node.labels.nodes.map((label) => label.name),
      labelIds: Object.fromEntries(node.labels.nodes.map((label) => [label.name, label.id])),
      pullRequests: [...pullRequests.values()],
      closedByMergedPr:
        node.state === 'CLOSED' && closer?.__typename === 'PullRequest' && closer.merged
          ? (author(closer.author) ?? { login: null, type: 'Unknown' })
          : null,
    },
    item: card ? { id: card.id, archived: card.isArchived, status: card.fieldValueByName?.name ?? null } : null,
  };
};

const describe = (decision, item) => {
  const parts = [];
  if (decision.add) {
    parts.push('add to the board');
  }
  if (decision.unarchive) {
    parts.push('unarchive');
  }
  if (decision.status) {
    parts.push(`status ${item?.status ?? '(none)'} -> ${decision.status}`);
  }
  if (decision.removeLabel) {
    parts.push(`remove "${TRIAGE_LABEL}"`);
  }
  if (decision.assign) {
    parts.push(`assign @${decision.assign}`);
  }
  for (const label of decision.addLabels) {
    parts.push(`add "${label}"`);
  }
  for (const label of decision.removeLabels) {
    parts.push(`remove "${label}"`);
  }
  return parts.length > 0 ? parts.join(', ') : 'nothing to change';
};

const setStatus = async (gh, project, itemId, status) => {
  const option = project.options[status];
  if (!option) {
    throw new Error(`the board has no "${status}" status`);
  }
  await gh.graphql(
    `mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option }
      }) { projectV2Item { id } }
    }`,
    { project: project.id, item: itemId, field: project.statusFieldId, option },
  );
};

const apply = async (gh, project, repo, number, { issue, item }, decision) => {
  let itemId = item?.id;
  if (decision.add) {
    const data = await gh.graphql(
      `mutation($project: ID!, $content: ID!) {
        addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
      }`,
      { project: project.id, content: issue.id },
    );
    itemId = data.addProjectV2ItemById.item.id;
  }
  if (decision.unarchive) {
    await gh.graphql(
      `mutation($project: ID!, $item: ID!) {
        unarchiveProjectV2Item(input: { projectId: $project, itemId: $item }) { item { id } }
      }`,
      { project: project.id, item: itemId },
    );
  }
  if (decision.status) {
    await setStatus(gh, project, itemId, decision.status);
  }
  const removed = [...(decision.removeLabel ? [TRIAGE_LABEL] : []), ...decision.removeLabels];
  if (removed.length > 0) {
    await gh.graphql(
      `mutation($issue: ID!, $labels: [ID!]!) {
        removeLabelsFromLabelable(input: { labelableId: $issue, labelIds: $labels }) { clientMutationId }
      }`,
      { issue: issue.id, labels: removed.map((label) => issue.labelIds[label]) },
    );
  }
  if (decision.addLabels.length > 0) {
    await gh.rest('POST', `repos/${repo}/issues/${number}/labels`, { labels: decision.addLabels });
  }
  if (decision.assign) {
    await gh.rest('POST', `repos/${repo}/issues/${number}/assignees`, { assignees: [decision.assign] });
  }
};

export const syncIssue = async (gh, project, { repo, number, unlinked }, dryRun) => {
  const state = await readIssue(gh, project, repo, number);
  if (!state) {
    console.log(`::warning::${repo}#${number}: not an issue of the repository, skipped`);
    return;
  }
  const decision = decide(state.issue, state.item, { unlinked });
  // The assignees endpoint silently ignores a login that cannot be assigned, such as a fork's
  // author, so without this check the same assignment would be retried on every pass.
  if (decision.assign && !(await gh.canAssign(repo, decision.assign))) {
    decision.assign = null;
  }
  const summary = describe(decision, state.item);
  console.log(`${repo}#${number}: ${dryRun ? '[dry run] ' : ''}${summary}`);
  if (!dryRun && summary !== 'nothing to change') {
    await apply(gh, project, repo, number, state, decision);
  }
};

/**
 * Adds to the board, in Inbox, the open issues of the documentation repository `repo` that concern
 * OpenCRQ and have no card, archived or not: a card deleted from the board comes back, an archived
 * one stays archived. A card left without a status, by a run that failed between the two writes,
 * gets Inbox on the next one. Their cards are not moved otherwise: the rules of `decide` follow the
 * pull requests and assignees of a repository the App is installed on.
 */
export const addDocsIssues = async (gh, project, repo, dryRun) => {
  const cards = await paginate(gh, BOARD_CARDS_QUERY, { id: project.id }, (data) => data.node.items);
  const onBoard = new Map(
    cards
      .filter(({ type, content }) => type === 'ISSUE' && content?.repository?.nameWithOwner.toLowerCase() === repo.toLowerCase())
      .map((card) => [card.content.number, card]),
  );
  const issues = await paginate(gh, DOCS_ISSUES_QUERY, splitRepo(repo), (data) => data.repository.issues);
  let changes = 0;
  for (const issue of issues.filter(concernsOpenCrq).sort((a, b) => a.number - b.number)) {
    const card = onBoard.get(issue.number);
    if (card && (card.isArchived || card.fieldValueByName?.name)) {
      continue;
    }
    changes += 1;
    console.log(
      `${repo}#${issue.number}: ${dryRun ? '[dry run] ' : ''}${card ? 'status (none)' : 'add to the board'} -> ${STATUS.inbox}`,
    );
    if (dryRun) {
      continue;
    }
    let itemId = card?.id;
    if (!card) {
      const data = await gh.graphql(
        `mutation($project: ID!, $content: ID!) {
          addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
        }`,
        { project: project.id, content: issue.id },
      );
      itemId = data.addProjectV2ItemById.item.id;
    }
    await setStatus(gh, project, itemId, STATUS.inbox);
  }
  if (changes === 0) {
    console.log(`${repo}: no OpenCRQ issue missing from the board`);
  }
};

/**
 * Deletes every pull request card of the board, archived ones included: the board tracks issues, and
 * nothing here moves a pull request's card. A card the token cannot read comes back `REDACTED` and
 * stays, since it can just as well be a private issue. A card of a repository outside `repos` is
 * counted but not named, since that repository may be private and this run's log may not be. Returns
 * the number of cards that could not be deleted.
 */
export const removePullRequests = async (gh, project, repos, dryRun) => {
  const wanted = new Set(repos.map((repo) => repo.toLowerCase()));
  const cards = await paginate(gh, BOARD_CARDS_QUERY, { id: project.id }, (data) => data.node.items);
  const prefix = dryRun ? '[dry run] ' : '';
  let others = 0;
  let failures = 0;
  for (const card of cards.filter(({ type }) => type === 'PULL_REQUEST')) {
    const repo = card.content?.repository?.nameWithOwner;
    const named = repo && wanted.has(repo.toLowerCase());
    if (named) {
      console.log(`${repo}#${card.content.number}: ${prefix}delete the pull request card`);
    } else {
      others += 1;
    }
    if (dryRun) {
      continue;
    }
    try {
      await gh.graphql(
        `mutation($project: ID!, $item: ID!) {
          deleteProjectV2Item(input: { projectId: $project, itemId: $item }) { deletedItemId }
        }`,
        { project: project.id, item: card.id },
      );
    } catch (error) {
      failures += 1;
      console.log(`::error::${named ? `${repo}#${card.content.number}` : 'a pull request card of another repository'}: ${error.message}`);
    }
  }
  if (others > 0) {
    console.log(`${prefix}delete ${others} pull request card(s) of other repositories`);
  }
  return failures;
};

const parseArgs = (argv) => {
  const args = { issues: [], prs: [], repos: [], docs: [], all: false, dryRun: false, project: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = () => {
      i += 1;
      if (argv[i] === undefined) {
        throw new Error(`${flag} needs a value`);
      }
      return argv[i];
    };
    if (flag === '--project') {
      args.project = value();
    } else if (flag === '--issue') {
      args.issues.push(parseRef(value()));
    } else if (flag === '--pr') {
      args.prs.push(parseRef(value()));
    } else if (flag === '--repo') {
      args.repos.push(value());
    } else if (flag === '--docs') {
      args.docs.push(value());
    } else if (flag === '--all') {
      args.all = true;
    } else if (flag === '--dry-run') {
      args.dryRun = true;
    } else {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }
  if (!args.project?.match(/^[\w.-]+\/\d+$/)) {
    throw new Error('--project <org>/<number> is required');
  }
  if (args.all && args.repos.length === 0) {
    throw new Error('--all needs at least one --repo');
  }
  return args;
};

export const readProject = async (gh, ref) => {
  const [org, number] = ref.split('/');
  const data = await gh.graphql(PROJECT_QUERY, { org, number: Number(number) });
  const project = data.organization.projectV2;
  if (!project?.field) {
    throw new Error(`Project ${ref} or its Status field is not readable with this token`);
  }
  return {
    id: project.id,
    statusFieldId: project.field.id,
    options: Object.fromEntries(project.field.options.map((option) => [option.name, option.id])),
  };
};

/**
 * The issues a run concerns, each once, never one of a repository the run was not given: an issue
 * of another repository may be private, and this run's log may not be. `args.previousBody` is the
 * body the single `--pr` had before an edit.
 */
export const targets = async (gh, project, args) => {
  const keys = new Map();
  const add = (repo, number, unlinked = false) =>
    keys.set(`${repo.toLowerCase()}#${number}`, { repo, number, unlinked });

  for (const { repo, number } of args.issues) {
    add(repo, number);
  }
  for (const { repo, number } of args.prs) {
    const variables = { ...splitRepo(repo), number };
    const data = await gh.graphql(PR_QUERY, { ...variables, after: null });
    const pull = data.repository.pullRequest;
    if (!pull) {
      continue;
    }
    const closing = await paginate(gh, PR_QUERY, variables, (next) => next.repository.pullRequest.closingIssuesReferences, {
      page: pull.closingIssuesReferences,
    });
    const linked = new Set([
      ...closing
        .filter((issue) => issue.repository.nameWithOwner.toLowerCase() === repo.toLowerCase())
        .map((issue) => issue.number),
      ...(await linkedNumbers(gh, repo, pull.body)).partOf,
    ]);
    for (const linkedNumber of linked) {
      add(repo, linkedNumber);
    }
    const previously = await linkedNumbers(gh, repo, args.previousBody);
    for (const previous of [...previously.closing, ...previously.partOf]) {
      if (!linked.has(previous)) {
        add(repo, previous, true);
      }
    }
  }
  if (args.all) {
    const wanted = new Map(args.repos.map((repo) => [repo.toLowerCase(), repo]));
    const items = await paginate(gh, PROJECT_ITEMS_QUERY, { id: project.id }, (data) => data.node.items);
    for (const { content } of items) {
      const repo = content?.repository && wanted.get(content.repository.nameWithOwner.toLowerCase());
      if (repo) {
        add(repo, content.number);
      }
    }
    for (const repo of args.repos) {
      const issues = await paginate(gh, OPEN_ISSUES_QUERY, splitRepo(repo), (data) => data.repository.issues);
      for (const { number } of issues) {
        add(repo, number);
      }
    }
  }
  return [...keys.values()].sort((a, b) => a.repo.localeCompare(b.repo) || a.number - b.number);
};

const main = async () => {
  const args = { ...parseArgs(process.argv.slice(2)), previousBody: process.env.PR_PREVIOUS_BODY };
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error('GH_TOKEN or GITHUB_TOKEN is required');
  }
  const gh = client(token);
  const project = await readProject(gh, args.project);
  if (!project.options[STATUS.toDemo]) {
    console.log(`The board has no "${STATUS.toDemo}" status: a move there would fail.`);
  }

  let failures = 0;
  for (const target of await targets(gh, project, args)) {
    try {
      await syncIssue(gh, project, target, args.dryRun);
    } catch (error) {
      failures += 1;
      console.log(`::error::${target.repo}#${target.number}: ${error.message}`);
    }
  }
  if (args.all) {
    try {
      failures += await removePullRequests(gh, project, args.repos, args.dryRun);
    } catch (error) {
      failures += 1;
      console.log(`::error::pull request cards: ${error.message}`);
    }
  }
  for (const repo of args.docs) {
    try {
      await addDocsIssues(gh, project, repo, args.dryRun);
    } catch (error) {
      failures += 1;
      console.log(`::error::${repo}: ${error.message}`);
    }
  }
  if (failures > 0) {
    process.exitCode = 1;
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.log(`::error::${error.message}`);
    process.exitCode = 1;
  });
}
