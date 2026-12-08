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
  const legacyProtocol = { pattern: /^legacy protocol \S+ accepted$/i, afterEndpoint: true };
  const noTls13 = { pattern: /^TLS 1\.3 not supported$/i, afterEndpoint: true };
  const readyLine = TLS_PQC_RECOGNISED_WORDINGS.find(({ name }) => name === 'ready line') ?? { pattern: /$^/, afterEndpoint: true };

  it('finds a sentence right after the endpoint the injector writes first', () => {
    expect(wordingIsIn(legacyProtocol, ['0: legacy protocol 0 accepted'])).toBe(true);
  });

  it('does not find a sentence after anything but the endpoint\'s field and colon', () => {
    expect(wordingIsIn(noTls13, ['Error while foo: TLS 1.3 not supported'])).toBe(false);
    expect(wordingIsIn(noTls13, ['probe 0: TLS 1.3 not supported'])).toBe(false);
    expect(wordingIsIn(noTls13, ['TLS 1.3 not supported'])).toBe(false);
    expect(wordingIsIn(legacyProtocol, ['0: the legacy protocol 0 accepted'])).toBe(false);
  });

  it('finds the ready line only as the sentence after the endpoint, never as a constant or inside a count', () => {
    expect(wordingIsIn(readyLine, ['0: post-quantum ready (0 negotiated, 0 only, chain passes)'])).toBe(true);
    expect(wordingIsIn(readyLine, [
      'post-quantum ready',
      'TLS and post-quantum readiness: 0 endpoint(s) checked, 0 post-quantum ready, 0 vulnerable',
    ])).toBe(false);
  });

  it('tests a value that is not a sentence on the whole literal', () => {
    const exposureId = { pattern: /^TLS-PQC-LEGACY-PROTOCOL$/i, afterEndpoint: false };
    expect(wordingIsIn(exposureId, ['TLS-PQC-LEGACY-PROTOCOL'])).toBe(true);
    expect(wordingIsIn(exposureId, ['TLS-PQC-LEGACY-PROTOCOL-V2'])).toBe(false);
  });

  it('reads a literal without its surrounding whitespace, as a triple-quoted string spreads it', () => {
    expect(wordingIsIn(noTls13, pythonStringLiterals('line = f"""\n    {subject}: TLS 1.3 not supported\n"""'))).toBe(true);
    expect(wordingIsIn({ pattern: /^TLS-PQC-LEGACY-PROTOCOL$/i, afterEndpoint: false }, pythonStringLiterals('ID = """\nTLS-PQC-LEGACY-PROTOCOL\n"""'))).toBe(true);
  });

  it('does not find a reworded sentence', () => {
    expect(wordingIsIn(noTls13, ['0: TLS 1.3 not offered'])).toBe(false);
    expect(wordingIsIn(noTls13, ['0: TLS 1.3 not supported by the server'])).toBe(false);
  });

  it('is not changed by a global pattern tested more than once', () => {
    const wording = { pattern: /ready/g, afterEndpoint: false };
    expect(wordingIsIn(wording, ['ready'])).toBe(true);
    expect(wordingIsIn(wording, ['ready'])).toBe(true);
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

  it.each(TLS_PQC_RECOGNISED_WORDINGS)('finds the $name in the injector\'s format strings', (wording) => {
    expect(wordingIsIn(wording, injector)).toBe(true);
  });
});
