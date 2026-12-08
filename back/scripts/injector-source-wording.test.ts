import { describe, expect, it } from 'vitest';
import { TLS_PQC_RECOGNISED_WORDINGS } from '../src/features/openaev-sync/openaev-tls-pqc';
import { pythonStringLiterals, wordingIsIn } from './injector-source-wording';

const py = (...lines: Array<string>): string => lines.join('\n');

describe('pythonStringLiterals', () => {
  it('joins adjacent literals across lines, comments and continuations, as Python does', () => {
    expect(pythonStringLiterals(py(
      'line = (',
      '    f"{subject}: hybrid post-quantum key exchange {HYBRID_GROUP} not "',
      '    # the group the server chose',
      '    f"negotiated (group {group})"',
      ')',
      'other = "a" \\',
      '    \'b\'',
    ))).toEqual([
      '0: hybrid post-quantum key exchange 0 not negotiated (group 0)',
      'ab',
    ]);
  });

  it('keeps literals apart when an operator, a comma or a statement separates them', () => {
    expect(pythonStringLiterals(py(
      'x = "a" + "b"',
      'y = ("c", "d")',
      'z = "e"',
      'w = "f"',
    ))).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('reads every replacement field as one token, whatever its expression, conversion or format spec', () => {
    expect(pythonStringLiterals(py(
      'a = f"{subject}: TLS handshake failed ({self.error or \'no answer\'})"',
      'b = f"{value!r:>{width}} and {{braces}}"',
      'c = rf"{x}\\d"',
      'd = f"{", ".join(names)} listed"',
    ))).toEqual([
      '0: TLS handshake failed (0)',
      '0 and {braces}',
      '0\\d',
      '0 listed',
    ]);
  });

  it('decodes escapes, except in a raw string', () => {
    expect(pythonStringLiterals(py(
      'a = \'it\\\'s\\tthere\'',
      'b = r"\\t"',
    ))).toEqual(['it\'s\tthere', '\\t']);
  });

  it('leaves out a literal standing alone as a statement, a docstring first', () => {
    expect(pythonStringLiterals(py(
      '"""Module docstring: \'web-02: not scanned, loopback\'."""',
      'def describe(self) -> str:',
      '    """E.g. \'web-02: not scanned, seen IP 127.0.0.1 is loopback\'."""',
      '    return (',
      '        f"{self.asset_label()}: not scanned, {self.reason} "',
      '        f"(target property {self.selector})"',
      '    )',
    ))).toEqual(['0: not scanned, 0 (target property 0)']);
  });

  it('does not read an identifier ending in a prefix letter as a string prefix', () => {
    expect(pythonStringLiterals('if"x" in elif_values: pass')).toEqual(['x']);
  });
});

describe('wordingIsIn', () => {
  it('finds a sentence anchored to its start after the endpoint the injector writes first', () => {
    expect(wordingIsIn(/^legacy protocol \S+ accepted$/i, ['0: legacy protocol 0 accepted'])).toBe(true);
    expect(wordingIsIn(/^legacy protocol \S+ accepted$/i, ['legacy protocol 0 accepted'])).toBe(true);
  });

  it('does not find a sentence anchored to its start in the middle of another one', () => {
    expect(wordingIsIn(/^legacy protocol \S+ accepted$/i, ['0: the legacy protocol 0 accepted'])).toBe(false);
  });

  it('does not find a reworded sentence', () => {
    expect(wordingIsIn(/^TLS 1\.3 not supported$/i, ['0: TLS 1.3 not offered'])).toBe(false);
    expect(wordingIsIn(/^TLS 1\.3 not supported$/i, ['0: TLS 1.3 not supported by the server'])).toBe(false);
  });

  it('is not changed by a global pattern tested more than once', () => {
    const pattern = /ready/g;
    expect(wordingIsIn(pattern, ['ready'])).toBe(true);
    expect(wordingIsIn(pattern, ['ready'])).toBe(true);
  });
});

describe('the wordings the tls-pqc reader recognises', () => {
  // The injector's format strings, as it writes each sentence the reader recognises.
  const injector = pythonStringLiterals(py(
    'EXPOSURE_IDS = {',
    '    KIND_HYBRID_MISSING: "TLS-PQC-CLASSICAL-KEY-EXCHANGE",',
    '    KIND_LEGACY_PROTOCOL: "TLS-PQC-LEGACY-PROTOCOL",',
    '}',
    'a = f"{subject}: TLS handshake failed ({self.error or \'no answer\'})"',
    'b = (',
    '    f"{subject}: hybrid post-quantum key exchange {HYBRID_GROUP} not "',
    '    f"negotiated (group {group}): traffic is exposed to harvest now, "',
    '    "decrypt later"',
    ')',
    'c = f"{subject}: legacy protocol {version} accepted"',
    'd = f"{subject}: TLS 1.3 not supported"',
    'e = f"{subject}: certificate \'{cert.label()}\' is weak: " f"{\', \'.join(reasons)}"',
    'f = (',
    '    f"{subject}: CA certificate \'{cert.label()}\' uses an ECDSA P-256 "',
    '    f"key, distrusted by Chrome from {CHROME_P256_DISTRUST_DATE}"',
    ')',
    'g = (',
    '    f"{subject}: certificate \'{cert.label()}\' key "',
    '    f"{cert.public_key_algorithm} {cert.public_key_size} bits is below "',
    '    f"the {floor} transition floor"',
    ')',
    'h = f"{label}: not checked (scan time limit reached)"',
    'i = f"{subject}: post-quantum ready ({HYBRID_GROUP} negotiated, "',
    'j = f"{self.asset_label()}: not scanned, {self.reason} "',
  ));

  it.each(TLS_PQC_RECOGNISED_WORDINGS)('finds the $name in the injector\'s format strings', ({ pattern }) => {
    expect(wordingIsIn(pattern, injector)).toBe(true);
  });
});
