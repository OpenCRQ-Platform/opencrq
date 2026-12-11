/**
 * The rules of `.github/scripts/project-sync.mjs`, one scenario per behaviour the board promises.
 * Run with `yarn test:scripts`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import {
  addDocsIssues,
  client,
  CLOSING_LABELS,
  concernsOpenCrq,
  decide,
  DOCS_FACTORY,
  linkedNumbers,
  readIssue,
  removePullRequests,
  STATUS,
  syncIssue,
  targets,
  TRIAGE_LABEL,
} from '../.github/scripts/project-sync.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const alice = { login: 'alice', type: 'User' };
const bot = { login: 'renovate', type: 'Bot' };

const issue = (overrides = {}) => ({
  state: 'OPEN',
  assignees: ['owner'],
  labels: [],
  pullRequests: [],
  closedByMergedPr: null,
  ...overrides,
});

const pr = (overrides = {}) => ({ number: 1, state: 'OPEN', isDraft: false, author: alice, ...overrides });

const card = (status, overrides = {}) => ({ id: 'item', archived: false, status, ...overrides });

describe('project-sync rules', () => {
  it('adds an open issue missing from the board, in Inbox', () => {
    const decision = decide(issue(), null);
    assert.equal(decision.add, true);
    assert.equal(decision.status, STATUS.inbox);
  });

  it('leaves a closed issue missing from the board off it', () => {
    const decision = decide(issue({ state: 'CLOSED' }), null);
    assert.equal(decision.add, false);
    assert.equal(decision.status, null);
  });

  it('puts the issue of an open draft pull request in In progress, from any planning status', () => {
    for (const status of [STATUS.inbox, STATUS.backlog, STATUS.todo]) {
      assert.equal(decide(issue({ pullRequests: [pr({ isDraft: true })] }), card(status)).status, STATUS.inProgress);
    }
  });

  it('moves it to In review once the pull request is ready, and keeps it there whatever the review says', () => {
    const ready = issue({ pullRequests: [pr()] });
    assert.equal(decide(ready, card(STATUS.inProgress)).status, STATUS.inReview);
    assert.equal(decide(ready, card(STATUS.inReview)).status, null);
  });

  it('prefers In review when one of several open pull requests is ready', () => {
    const both = issue({ pullRequests: [pr({ isDraft: true }), pr({ number: 2 })] });
    assert.equal(decide(both, card(STATUS.inProgress)).status, STATUS.inReview);
  });

  it('puts a card moved by hand to In review back in In progress while its pull request is a draft', () => {
    assert.equal(decide(issue({ pullRequests: [pr({ isDraft: true })] }), card(STATUS.inReview)).status, STATUS.inProgress);
  });

  it('sends the issue back to Todo when its last open pull request is closed unmerged', () => {
    const closed = issue({ pullRequests: [pr({ state: 'CLOSED' })] });
    assert.equal(decide(closed, card(STATUS.inReview)).status, STATUS.todo);
    assert.equal(decide(closed, card(STATUS.inProgress)).status, STATUS.todo);
  });

  it('leaves a card that a closed pull request no longer implies in its planning status', () => {
    assert.equal(decide(issue({ pullRequests: [pr({ state: 'CLOSED' })] }), card(STATUS.backlog)).status, null);
  });

  it('leaves an issue no pull request ever closed where a person put it', () => {
    assert.equal(decide(issue(), card(STATUS.inProgress)).status, null);
  });

  it('sends a card moved by hand to In review back to Todo while no pull request is open', () => {
    assert.equal(decide(issue(), card(STATUS.inReview)).status, STATUS.todo);
  });

  it('sends the issue back to Todo when the edit of its only pull request drops the reference', () => {
    assert.equal(decide(issue(), card(STATUS.inProgress), { unlinked: true }).status, STATUS.todo);
    assert.equal(decide(issue(), card(STATUS.inReview), { unlinked: true }).status, STATUS.todo);
  });

  it('keeps the issue in In progress between two chunks, once one merged and none is open', () => {
    const between = issue({ pullRequests: [pr({ state: 'MERGED', partOf: true }), pr({ number: 2, state: 'CLOSED' })] });
    assert.equal(decide(between, card(STATUS.inReview)).status, STATUS.inProgress);
    assert.equal(decide(between, card(STATUS.inProgress)).status, null);
  });

  it('treats an open chunk like a closing pull request', () => {
    const chunk = issue({ pullRequests: [pr({ isDraft: true, partOf: true })] });
    assert.equal(decide(chunk, card(STATUS.todo)).status, STATUS.inProgress);
  });

  it('moves an issue closed by a merged pull request to To demo, not to Done', () => {
    const merged = issue({ state: 'CLOSED', closedByMergedPr: alice, pullRequests: [pr({ state: 'MERGED' })] });
    assert.equal(decide(merged, card(STATUS.inReview)).status, STATUS.toDemo);
  });

  it('keeps it in Done once a person moved it there after the demo', () => {
    const merged = issue({ state: 'CLOSED', closedByMergedPr: alice, pullRequests: [pr({ state: 'MERGED' })] });
    assert.equal(decide(merged, card(STATUS.done)).status, null);
  });

  it('moves an issue closed without a pull request to Done', () => {
    assert.equal(decide(issue({ state: 'CLOSED' }), card(STATUS.backlog)).status, STATUS.done);
  });

  it('moves an issue closed by hand to Done even when an unmerged pull request closes it', () => {
    const issueWithPr = issue({ state: 'CLOSED', pullRequests: [pr({ state: 'CLOSED' })] });
    assert.equal(decide(issueWithPr, card(STATUS.inReview)).status, STATUS.done);
  });

  it('sends a reopened issue to Todo', () => {
    assert.equal(decide(issue(), card(STATUS.done)).status, STATUS.todo);
    assert.equal(decide(issue(), card(STATUS.toDemo)).status, STATUS.todo);
  });

  it('unarchives a reopened issue, and leaves a closed archived one alone', () => {
    const reopened = decide(issue(), card(STATUS.done, { archived: true }));
    assert.equal(reopened.unarchive, true);
    assert.equal(reopened.status, STATUS.todo);
    const closed = decide(issue({ state: 'CLOSED' }), card(STATUS.done, { archived: true }));
    assert.equal(closed.unarchive, false);
    assert.equal(closed.status, null);
  });

  it('drops the triage label once the card has left Inbox, and keeps it while it is there', () => {
    const triaged = issue({ labels: [TRIAGE_LABEL] });
    assert.equal(decide(triaged, card(STATUS.backlog)).removeLabel, true);
    assert.equal(decide(triaged, card(STATUS.inbox)).removeLabel, false);
    assert.equal(decide(triaged, null).removeLabel, false);
  });

  it('assigns the author of the pull request to an issue without assignee', () => {
    assert.equal(decide(issue({ assignees: [], pullRequests: [pr({ isDraft: true })] }), card(STATUS.todo)).assign, 'alice');
  });

  it('keeps an existing assignee', () => {
    assert.equal(decide(issue({ pullRequests: [pr()] }), card(STATUS.todo)).assign, null);
  });

  it('assigns no bot', () => {
    assert.equal(decide(issue({ assignees: [], pullRequests: [pr({ author: bot })] }), card(STATUS.todo)).assign, null);
  });

  it('assigns the author of a later pull request when the first open one is a bot', () => {
    const both = issue({ assignees: [], pullRequests: [pr({ author: bot }), pr({ number: 2, author: alice })] });
    assert.equal(decide(both, card(STATUS.todo)).assign, 'alice');
  });

  it('assigns the author of the merged pull request to an issue waiting for its demo without assignee', () => {
    const merged = issue({ state: 'CLOSED', assignees: [], closedByMergedPr: alice });
    assert.equal(decide(merged, card(STATUS.inReview)).assign, 'alice');
    assert.equal(decide(merged, card(STATUS.done)).assign, null);
  });

  it('changes nothing on a card already where its pull request says', () => {
    assert.deepEqual(decide(issue({ pullRequests: [pr({ isDraft: true })] }), card(STATUS.inProgress)), {
      add: false,
      unarchive: false,
      status: null,
      removeLabel: false,
      assign: null,
      addLabels: [],
      removeLabels: [],
    });
  });

  it('labels a closed issue from its close reason, merged pull request or not', () => {
    const closed = (stateReason, overrides) => issue({ state: 'CLOSED', stateReason, ...overrides });
    assert.deepEqual(decide(closed('COMPLETED', { closedByMergedPr: alice }), card(STATUS.inReview)).addLabels, ['solved']);
    assert.deepEqual(decide(closed('COMPLETED'), card(STATUS.backlog)).addLabels, ['solved']);
    assert.deepEqual(decide(closed('NOT_PLANNED'), card(STATUS.backlog)).addLabels, ['wontfix']);
    assert.deepEqual(decide(closed('DUPLICATE'), card(STATUS.inbox)).addLabels, ['duplicate']);
  });

  it('labels a closed issue missing from the board or whose card is archived', () => {
    const closed = issue({ state: 'CLOSED', stateReason: 'COMPLETED' });
    assert.deepEqual(decide(closed, null).addLabels, ['solved']);
    assert.deepEqual(decide(closed, card(STATUS.done, { archived: true })).addLabels, ['solved']);
  });

  it('leaves a closed issue that already carries a closing label as it is', () => {
    for (const label of Object.values(CLOSING_LABELS)) {
      const decision = decide(issue({ state: 'CLOSED', stateReason: 'COMPLETED', labels: [label] }), card(STATUS.done));
      assert.deepEqual([decision.addLabels, decision.removeLabels], [[], []]);
    }
  });

  it('adds no label to an issue closed without a known reason', () => {
    assert.deepEqual(decide(issue({ state: 'CLOSED', stateReason: null }), card(STATUS.done)).addLabels, []);
  });

  it('drops every closing label from a reopened issue', () => {
    const reopened = issue({ stateReason: 'REOPENED', labels: ['bug', 'solved', 'wontfix', 'duplicate'] });
    const decision = decide(reopened, card(STATUS.done));
    assert.deepEqual(decision.removeLabels, ['solved', 'wontfix', 'duplicate']);
    assert.deepEqual(decision.addLabels, []);
  });

  it('leaves the closing label a triager put on an issue never closed', () => {
    const decision = decide(issue({ stateReason: null, labels: ['duplicate'] }), card(STATUS.backlog));
    assert.deepEqual([decision.addLabels, decision.removeLabels], [[], []]);
  });
});

// GitHub's rendering of each body with `org/repo` as context, as `POST /markdown` returns it, its
// links stripped of their `data-` attributes.
const link = (number) => `<a class="issue-link js-issue-link" href="https://github.com/org/repo/issues/${number}">#${number}</a>`;
const RENDERED = {
  'Closes #12, fixes: #13 and Resolved org/repo#14.\nRefs #15, closes other/repo#16': `<p dir="auto">Closes ${link(12)}, fixes: ${link(13)} and Resolved ${link(14)}.<br>
Refs ${link(15)}, closes other/repo#16</p>`,
  'Closes https://github.com/org/repo/issues/12 and fixes https://github.com/other/repo/issues/13': `<p dir="auto">Closes ${link(12)} and fixes <a href="https://github.com/other/repo/issues/13">https://github.com/other/repo/issues/13</a></p>`,
  '<!-- Use "Closes #123" to auto-close on merge, or "Part of #123" when this PR is one step. -->\n* Closes #7': `
<ul dir="auto">
<li>Closes ${link(7)}</li>
</ul>`,
  'Closes #7, not `Closes #123`\n```md\nCloses #124\n```\n\n    fixes #125\n\nFixes #8': `<p dir="auto">Closes ${link(7)}, not <code class="notranslate">Closes #123</code></p>
<div class="highlight highlight-text-md" dir="auto"><pre class="notranslate">Closes <span class="pl-s">#<span class="pl-corl">124</span></span></pre></div>
<pre class="notranslate"><code class="notranslate">fixes #125
</code></pre>
<p dir="auto">Fixes ${link(8)}</p>`,
  'Closes `x` #123, closes #7`x`8': `<p dir="auto">Closes <code class="notranslate">x</code> ${link(123)}, closes ${link(7)}<code class="notranslate">x</code>8</p>`,
  '> ```\n> Part of #123\n\nPart of #7\n\n- ```\n  Part of #124\n\nPart of #8\n\n    ```\nPart of #9': `<blockquote>
<pre class="notranslate"><code class="notranslate">Part of #123
</code></pre>
</blockquote>
<p dir="auto">Part of ${link(7)}</p>
<ul dir="auto">
<li>
<pre class="notranslate"><code class="notranslate">Part of #124

</code></pre>
</li>
</ul>
<p dir="auto">Part of ${link(8)}</p>
<pre class="notranslate"><code class="notranslate">\`\`\`
</code></pre>
<p dir="auto">Part of ${link(9)}</p>`,
  'Part of #6': `<p dir="auto">Part of ${link(6)}</p>`,
  'Closes #5, closes #8, part of #9': `<p dir="auto">Closes ${link(5)}, closes ${link(8)}, part of ${link(9)}</p>`,
  'Closes #5, the template says `Closes #123`': `<p dir="auto">Closes ${link(5)}, the template says <code class="notranslate">Closes #123</code></p>`,
  'Part of #3': `<p dir="auto">Part of ${link(3)}</p>`,
};

const markdown = async (text, repo) => {
  assert.equal(repo, 'org/repo');
  assert.ok(text in RENDERED, `no recorded rendering of ${JSON.stringify(text)}`);
  return RENDERED[text];
};

describe('linkedNumbers', () => {
  const read = (body) => linkedNumbers({ markdown }, 'org/repo', body);

  it('reads the issues of the repository a body closes with a keyword', async () => {
    const { closing } = await read('Closes #12, fixes: #13 and Resolved org/repo#14.\nRefs #15, closes other/repo#16');
    assert.deepEqual(closing, [12, 13, 14]);
  });

  it('reads a full issue URL, and only of the repository', async () => {
    const { closing } = await read(
      'Closes https://github.com/org/repo/issues/12 and fixes https://github.com/other/repo/issues/13',
    );
    assert.deepEqual(closing, [12]);
  });

  it('ignores the HTML comments of the pull request template', async () => {
    assert.deepEqual(
      await read('<!-- Use "Closes #123" to auto-close on merge, or "Part of #123" when this PR is one step. -->\n* Closes #7'),
      { closing: [7], partOf: [] },
    );
  });

  it('ignores the references quoted in inline code, a fenced or an indented code block', async () => {
    const { closing } = await read('Closes #7, not `Closes #123`\n```md\nCloses #124\n```\n\n    fixes #125\n\nFixes #8');
    assert.deepEqual(closing, [7, 8]);
  });

  it('reads no keyword or number across removed code', async () => {
    assert.deepEqual((await read('Closes `x` #123, closes #7`x`8')).closing, [7]);
  });

  it('ends the code of a blockquote or a list item with its container, and opens none in an indented line', async () => {
    const { partOf } = await read(
      '> ```\n> Part of #123\n\nPart of #7\n\n- ```\n  Part of #124\n\nPart of #8\n\n    ```\nPart of #9',
    );
    assert.deepEqual(partOf, [7, 8, 9]);
  });

  it('renders no body without a candidate reference', async () => {
    const unused = { markdown: () => assert.fail('rendered') };
    for (const body of [undefined, '', 'Refs #15, see `x`']) {
      assert.deepEqual(await linkedNumbers(unused, 'org/repo', body), { closing: [], partOf: [] });
    }
  });
});

const page = (nodes, endCursor = null) => ({ pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes });

describe('targets', () => {
  const closingPages = {
    null: page([{ number: 4, repository: { nameWithOwner: 'other/private' } }], 'c1'),
    c1: page([{ number: 5, repository: { nameWithOwner: 'Org/Repo' } }]),
  };
  const gh = {
    graphql: async (_query, { after }) => ({
      repository: { pullRequest: { body: 'Part of #6', closingIssuesReferences: closingPages[after] } },
    }),
    markdown,
  };
  const args = { issues: [], prs: [{ repo: 'org/repo', number: 1 }], all: false };

  it('names no issue of another repository, and reads past the first page', async () => {
    assert.deepEqual(await targets(gh, {}, args), [
      { repo: 'org/repo', number: 5, unlinked: false },
      { repo: 'org/repo', number: 6, unlinked: false },
    ]);
  });

  it('marks the issues an edit no longer links', async () => {
    const edited = await targets(gh, {}, { ...args, previousBody: 'Closes #5, closes #8, part of #9' });
    assert.deepEqual(
      edited.filter((target) => target.unlinked).map((target) => target.number),
      [8, 9],
    );
  });

  it('marks no issue that an edited body only quoted in code', async () => {
    const edited = await targets(gh, {}, { ...args, previousBody: 'Closes #5, the template says `Closes #123`' });
    assert.deepEqual(
      edited.map((target) => target.number),
      [5, 6],
    );
  });
});

describe('client', () => {
  it('attaches the GraphQL errors to the error it throws', async (t) => {
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            data: { repository: { issue: null } },
            errors: [
              {
                type: 'NOT_FOUND',
                path: ['repository', 'issue'],
                message: 'Could not resolve to an Issue with the number of 123.',
              },
            ],
          }),
        ),
    );
    await assert.rejects(
      client('token').graphql('query', {}),
      (error) => error.errors[0].type === 'NOT_FOUND' && /Could not resolve/.test(error.message),
    );
  });

  it('renders a body with GitHub Flavored Markdown in the context of the repository', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<p dir="auto">x</p>'));
    assert.equal(await client('token').markdown('x', 'org/repo'), '<p dir="auto">x</p>');
    const [url, init] = fetch.mock.calls[0].arguments;
    assert.equal(url, 'https://api.github.com/markdown');
    assert.deepEqual(JSON.parse(init.body), { text: 'x', mode: 'gfm', context: 'org/repo' });
  });

  it('fails on a rendering error rather than read the error page as the body', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html>Server error</html>', { status: 500 }));
    await assert.rejects(client('token').markdown('Closes #7', 'org/repo'), /POST markdown: HTTP 500/);
  });
});

describe('readIssue', () => {
  const notFound = (issuePath) =>
    Object.assign(new Error('Could not resolve to an Issue with the number of 123.'), {
      errors: [{ type: 'NOT_FOUND', path: issuePath, message: 'Could not resolve to an Issue with the number of 123.' }],
    });
  const missing = {
    graphql: async () => {
      throw notFound(['repository', 'issue']);
    },
  };
  const linked = (number, overrides = {}) => ({
    number,
    state: 'OPEN',
    isDraft: false,
    author: { __typename: 'User', login: 'alice' },
    ...overrides,
  });
  const reference = (number, body, repository = 'org/repo') => ({
    source: { __typename: 'PullRequest', ...linked(number), body, repository: { nameWithOwner: repository } },
  });
  const gh = {
    graphql: async (query, variables) => {
      if (query.includes('projectItems')) {
        return {
          repository: {
            issue: {
              id: 'I',
              state: 'OPEN',
              assignees: { nodes: [] },
              labels: { nodes: [] },
              closedByPullRequestsReferences: page([linked(1, { state: 'CLOSED' })], 'c1'),
              references: page([reference(1, 'Part of #3')], 'r1'),
              closed: { nodes: [] },
              projectItems: { nodes: [] },
            },
          },
        };
      }
      if (variables.closingAfter === 'c1') {
        return { repository: { issue: { closedByPullRequestsReferences: page([linked(2)]) } } };
      }
      assert.equal(variables.referencesAfter, 'r1');
      return {
        repository: {
          issue: {
            references: page([
              reference(10, 'Part of #3'),
              reference(11, 'Mentions #3'),
              reference(12, 'Part of #3', 'other/repo'),
              reference(13, '<!-- or "Part of #123" -->\nMentions #3'),
              { source: { __typename: 'Issue' } },
            ]),
          },
        },
      };
    },
    markdown,
  };

  it('reads every closing pull request and the chunks whose body still says they are part of it', async () => {
    const { issue: read } = await readIssue(gh, { id: 'P' }, 'org/repo', 3);
    assert.deepEqual(
      read.pullRequests.map(({ number, partOf }) => [number, partOf]),
      [
        [1, false],
        [2, false],
        [10, true],
      ],
    );
  });

  it('proposes no assignment of a login that cannot be assigned', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    for (const canAssign of [true, false]) {
      await syncIssue({ ...gh, canAssign: async () => canAssign }, { id: 'P' }, { repo: 'org/repo', number: 3 }, true);
    }
    assert.match(logged[0], /assign @alice/);
    assert.doesNotMatch(logged[1], /assign/);
  });

  it('reads a number that is no issue of the repository as no issue', async () => {
    assert.equal(await readIssue(missing, { id: 'P' }, 'org/repo', 123), null);
  });

  it('still fails on any other GraphQL error', async () => {
    const failing = (error) => ({
      graphql: async () => {
        throw error;
      },
    });
    const forbidden = Object.assign(new Error('Forbidden'), {
      errors: [{ type: 'FORBIDDEN', path: ['repository', 'issue'] }],
    });
    const mixed = Object.assign(new Error('Not found; Forbidden'), {
      errors: [...notFound(['repository', 'issue']).errors, { type: 'FORBIDDEN', path: ['repository', 'issue'] }],
    });
    for (const error of [notFound(['repository']), forbidden, mixed]) {
      await assert.rejects(readIssue(failing(error), { id: 'P' }, 'org/repo', 123));
    }
  });

  it('labels a closed issue off the board, and removes the closing labels of a reopened one in one call', async (t) => {
    t.mock.method(console, 'log', () => {});
    const state = (overrides) => ({
      repository: {
        issue: {
          id: 'I',
          state: 'CLOSED',
          stateReason: 'NOT_PLANNED',
          assignees: { nodes: [{ login: 'owner' }] },
          labels: { nodes: [] },
          closedByPullRequestsReferences: page([]),
          references: page([]),
          closed: { nodes: [] },
          projectItems: { nodes: [] },
          ...overrides,
        },
      },
    });
    const writes = [];
    const recording = (issueState) => ({
      graphql: async (query, variables) => {
        if (query.includes('projectItems')) {
          return issueState;
        }
        writes.push(['graphql', variables]);
        return {};
      },
      rest: async (method, route, payload) => writes.push([method, route, payload]),
      markdown,
    });
    await syncIssue(recording(state()), { id: 'P' }, { repo: 'org/repo', number: 3 }, false);
    const triaged = { nodes: ['needs triage', 'solved', 'bug'].map((name) => ({ id: `L-${name}`, name })) };
    const item = { id: 'item', isArchived: false, project: { id: 'P' }, fieldValueByName: { name: STATUS.backlog } };
    await syncIssue(
      recording(state({ state: 'OPEN', stateReason: 'REOPENED', labels: triaged, projectItems: { nodes: [item] } })),
      { id: 'P' },
      { repo: 'org/repo', number: 4 },
      false,
    );
    const solved = { nodes: [{ id: 'L-solved', name: 'solved' }] };
    await syncIssue(
      recording(state({ state: 'OPEN', stateReason: 'REOPENED', labels: solved, projectItems: { nodes: [item] } })),
      { id: 'P' },
      { repo: 'org/repo', number: 5 },
      false,
    );
    assert.deepEqual(writes, [
      ['POST', 'repos/org/repo/issues/3/labels', { labels: ['wontfix'] }],
      ['graphql', { issue: 'I', labels: ['L-needs triage', 'L-solved'] }],
      ['graphql', { issue: 'I', labels: ['L-solved'] }],
    ]);
  });

  it('skips a number that is no issue of the repository with a warning, without failing', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    await syncIssue(missing, { id: 'P' }, { repo: 'org/repo', number: 123 }, false);
    assert.deepEqual(logged, ['::warning::org/repo#123: not an issue of the repository, skipped']);
  });
});

const feedback = (product) => `> quote\n\n**Page:** https://docs.example/page/\n**Version:** ${product} · latest\n`;

describe('concernsOpenCrq', () => {
  it('takes a reader feedback sent from an OpenCRQ page', () => {
    assert.equal(concernsOpenCrq({ title: 'Report: Glossary', body: feedback('OpenCRQ 0.261123.0') }), true);
  });

  it('leaves the feedback of another product, even one that names OpenCRQ in its text', () => {
    const body = `${feedback('XTM One 1.261119.1')}\nCheck against OpenCRQ writes into OpenCRQ.`;
    assert.equal(concernsOpenCrq({ title: 'Report: OpenCRQ', body }), false);
    assert.equal(concernsOpenCrq({ title: 'Feedback', body: feedback('latest') }), false);
  });

  it('takes the factory issue of an OpenCRQ release, and only from the factory', () => {
    const title = 'Documentation of opencrq 0.261130.0';
    assert.equal(concernsOpenCrq({ title, body: '', author: { login: DOCS_FACTORY } }), true);
    assert.equal(concernsOpenCrq({ title, body: '', author: { login: 'alice' } }), false);
    assert.equal(
      concernsOpenCrq({ title: 'Documentation of xtm-one 1.261129.0', body: '', author: { login: DOCS_FACTORY } }),
      false,
    );
  });
});

describe('addDocsIssues', () => {
  const docs = (number, overrides = {}) => ({
    id: `I${number}`,
    number,
    title: 'Feedback',
    body: feedback('OpenCRQ 1.0.0'),
    author: { login: 'alice' },
    ...overrides,
  });
  const boardCard = (number, overrides = {}) => ({
    id: `card-I${number}`,
    type: 'ISSUE',
    isArchived: false,
    fieldValueByName: { name: STATUS.backlog },
    content: { number, repository: { nameWithOwner: 'Docs/Repo' } },
    ...overrides,
  });
  const fakeBoard = ({ failStatusOnce = false } = {}) => {
    const cards = [
      boardCard(1, { isArchived: true, fieldValueByName: null }),
      boardCard(5),
      { id: 'other', type: 'ISSUE', content: { number: 2, repository: { nameWithOwner: 'org/repo' } } },
      { id: 'docs-pr', type: 'PULL_REQUEST', isArchived: false, fieldValueByName: null, content: { number: 2, repository: { nameWithOwner: 'Docs/Repo' } } },
      { id: 'draft', type: 'DRAFT_ISSUE', content: null },
    ];
    const calls = [];
    let fail = failStatusOnce;
    const gh = {
      graphql: async (query, variables) => {
        calls.push({ query, variables });
        if (query.includes('archivedStates')) {
          return { node: { items: page(cards.map((entry) => ({ ...entry }))) } };
        }
        if (query.includes('issues(')) {
          return {
            repository: {
              issues: page([docs(3), docs(1), docs(2), docs(5), docs(4, { body: feedback('OpenAEV 2.0.0') })]),
            },
          };
        }
        if (query.includes('addProjectV2ItemById')) {
          const number = Number(variables.content.slice(1));
          cards.push(boardCard(number, { fieldValueByName: null }));
          return { addProjectV2ItemById: { item: { id: `card-${variables.content}` } } };
        }
        if (query.includes('updateProjectV2ItemFieldValue')) {
          if (fail) {
            fail = false;
            throw new Error('transient failure');
          }
          cards.find((entry) => entry.id === variables.item).fieldValueByName = { name: STATUS.inbox };
        }
        return {};
      },
    };
    const added = () => calls.filter(({ query }) => query.includes('addProjectV2ItemById')).map(({ variables }) => variables.content);
    const status = (number) => cards.find((entry) => entry.id === `card-I${number}`)?.fieldValueByName?.name ?? null;
    return { gh, calls, added, status };
  };
  const project = { id: 'P', statusFieldId: 'F', options: { [STATUS.inbox]: 'inbox-option' } };

  it('adds in Inbox the OpenCRQ issues that have no card, and leaves the cards already there', async (t) => {
    t.mock.method(console, 'log', () => {});
    const board = fakeBoard();
    await addDocsIssues(board.gh, project, 'docs/repo', false);
    assert.deepEqual(board.added(), ['I2', 'I3']);
    assert.equal(board.status(2), STATUS.inbox);
    assert.equal(board.status(3), STATUS.inbox);
    assert.equal(board.status(1), null);
    assert.equal(board.status(5), STATUS.backlog);
  });

  it('puts in Inbox on the next run a card a failed run left without a status, without adding it twice', async (t) => {
    t.mock.method(console, 'log', () => {});
    const board = fakeBoard({ failStatusOnce: true });
    await assert.rejects(addDocsIssues(board.gh, project, 'docs/repo', false), /transient failure/);
    assert.equal(board.status(2), null);
    await addDocsIssues(board.gh, project, 'docs/repo', false);
    assert.deepEqual(board.added(), ['I2', 'I3']);
    assert.equal(board.status(2), STATUS.inbox);
    assert.equal(board.status(3), STATUS.inbox);
  });

  it('writes nothing on a dry run', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    const board = fakeBoard();
    await addDocsIssues(board.gh, project, 'docs/repo', true);
    assert.ok(!board.calls.some(({ query }) => query.includes('mutation')));
    assert.deepEqual(logged, [
      `docs/repo#2: [dry run] add to the board -> ${STATUS.inbox}`,
      `docs/repo#3: [dry run] add to the board -> ${STATUS.inbox}`,
    ]);
  });
});

describe('removePullRequests', () => {
  const pullCard = (id, repo, number, overrides = {}) => ({
    id, type: 'PULL_REQUEST', content: { number, repository: { nameWithOwner: repo } }, ...overrides,
  });
  const fakeBoard = ({ failOn = null } = {}) => {
    const cards = [
      pullCard('pr-7', 'Org/Repo', 7),
      pullCard('pr-8', 'org/repo', 8),
      pullCard('pr-other', 'org/elsewhere', 3),
      { id: 'issue-2', type: 'ISSUE', content: {} },
      { id: 'draft', type: 'DRAFT_ISSUE', content: {} },
      { id: 'unreadable', type: 'REDACTED', content: null },
    ];
    const calls = [];
    const gh = {
      graphql: async (query, variables) => {
        calls.push({ query, variables });
        if (query.includes('archivedStates')) {
          return { node: { items: page(cards.map((entry) => ({ ...entry }))) } };
        }
        if (query.includes('deleteProjectV2Item')) {
          if (variables.item === failOn) {
            throw new Error('transient failure');
          }
          return { deleteProjectV2Item: { deletedItemId: variables.item } };
        }
        return {};
      },
    };
    const deleted = () => calls.filter(({ query }) => query.includes('deleteProjectV2Item')).map(({ variables }) => variables.item);
    return { gh, calls, deleted };
  };
  const project = { id: 'P', statusFieldId: 'F', options: {} };

  it('deletes every pull request card, archived ones included, and leaves the issue, draft and unreadable cards', async (t) => {
    t.mock.method(console, 'log', () => {});
    const board = fakeBoard();
    assert.equal(await removePullRequests(board.gh, project, ['org/repo'], false), 0);
    assert.deepEqual(board.deleted(), ['pr-7', 'pr-8', 'pr-other']);
    assert.match(board.calls[0].query, /archivedStates: \[ARCHIVED, NOT_ARCHIVED\]/);
  });

  it('names the cards of the run\'s repositories and only counts the others', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    await removePullRequests(fakeBoard().gh, project, ['org/repo'], false);
    assert.deepEqual(logged, [
      'Org/Repo#7: delete the pull request card',
      'org/repo#8: delete the pull request card',
      'delete 1 pull request card(s) of other repositories',
    ]);
  });

  it('writes nothing on a dry run', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    const board = fakeBoard();
    await removePullRequests(board.gh, project, ['org/repo'], true);
    assert.ok(!board.calls.some(({ query }) => query.includes('mutation')));
    assert.deepEqual(logged, [
      'Org/Repo#7: [dry run] delete the pull request card',
      'org/repo#8: [dry run] delete the pull request card',
      '[dry run] delete 1 pull request card(s) of other repositories',
    ]);
  });

  it('reports a card it could not delete, without naming another repository, and deletes the rest', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (line) => logged.push(line));
    const board = fakeBoard({ failOn: 'pr-other' });
    assert.equal(await removePullRequests(board.gh, project, ['org/repo'], false), 1);
    assert.deepEqual(board.deleted(), ['pr-7', 'pr-8', 'pr-other']);
    assert.ok(logged.includes('::error::a pull request card of another repository: transient failure'));
    assert.ok(!logged.some((line) => line.includes('elsewhere')));
  });
});

describe('project-sync workflow', () => {
  const source = fs.readFileSync(path.join(ROOT, '.github/workflows/project-sync.yml'), 'utf8');
  const workflow = parse(source);
  const job = workflow.jobs.sync;

  it('reacts to every pull request, forks included, from the base branch workflow', () => {
    assert.ok('pull_request_target' in workflow.on);
    assert.ok(!('pull_request' in workflow.on));
    assert.doesNotMatch(job.if, /head\.repo/);
  });

  it('reconciles the whole board on a schedule', () => {
    assert.ok(workflow.on.schedule.length > 0);
    assert.match(job.steps.at(-1).run, /--all --repo "\$REPO"/);
  });

  it('adds the documentation issues about OpenCRQ on the same schedule', () => {
    assert.match(job.steps.at(-1).run, /\*\) target=\(--all --repo "\$REPO" --docs "\$DOCS_REPO"\)/);
    assert.equal(job.steps.at(-1).env.DOCS_REPO, 'FiligranHQ/xtm-docs');
  });

  it('never checks out the pull request code', () => {
    const checkout = job.steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ github.event.repository.default_branch }}');
  });

  it('reads only the code, with the workflow token', () => {
    assert.deepEqual(workflow.permissions, {});
    assert.deepEqual(job.permissions, { contents: 'read' });
  });

  it('skips while the App is not configured', () => {
    assert.match(job.if, /vars\.PROJECT_SYNC_CLIENT_ID != ''/);
  });
});
