import { Linter } from 'eslint';
import typescriptEslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { pageReloadSelectors } from './page-reload';

const lint = (code: string) => new Linter().verify(code, {
  languageOptions: { parser: typescriptEslint.parser },
  rules: { 'no-restricted-syntax': ['error', ...pageReloadSelectors] },
});

describe('pageReloadSelectors', () => {
  it('flags a reload of location, whichever global reaches it', () => {
    expect(lint('location.reload();')).toHaveLength(1);
    expect(lint('window.location.reload();')).toHaveLength(1);
    expect(lint('document.location.reload();')).toHaveLength(1);
    expect(lint('globalThis.location.reload();')).toHaveLength(1);
    expect(lint('self.location.reload();')).toHaveLength(1);
  });

  it('flags a reload handed over without being called', () => {
    expect(lint('button.onclick = window.location.reload;')).toHaveLength(1);
  });

  it('flags the bracket and destructured ways around the dot', () => {
    expect(lint('window.location[\'reload\']();')).toHaveLength(1);
    expect(lint('const { reload } = window.location;')).toHaveLength(1);
    expect(lint('const { reload: r } = location;')).toHaveLength(1);
  });

  it('lets a navigation through', () => {
    expect(lint('window.location.assign(\'/\');')).toHaveLength(0);
    expect(lint('const { pathname } = window.location;')).toHaveLength(0);
  });

  it('lets a reload of an object that only names its field location through', () => {
    expect(lint('router.location.reload();')).toHaveLength(0);
    expect(lint('const { reload } = router.location;')).toHaveLength(0);
  });
});
