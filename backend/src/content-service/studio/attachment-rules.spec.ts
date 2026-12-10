import { describe, expect, it } from 'vitest';
import { isInlineType, sanitizeFilename, titleFromFilename, titleFromUrl } from './attachment-rules.js';

describe('sanitizeFilename', () => {
  it('quita cualquier ruta, de Unix o de Windows', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('C:\\Users\\yo\\Diapositivas.pdf')).toBe('Diapositivas.pdf');
  });

  it('quita caracteres de control y comillas, y conserva los nombres que empiezan con punto', () => {
    expect(sanitizeFilename('ma\u0000l\nicioso".zip')).toBe('malicioso.zip');
    expect(sanitizeFilename('.env')).toBe('.env');
  });

  it('conserva acentos y espacios simples', () => {
    expect(sanitizeFilename('  Clase   2 – código.zip ')).toBe('Clase 2 – código.zip');
  });

  it('usa «archivo» si no queda nada', () => {
    expect(sanitizeFilename('../')).toBe('archivo');
    expect(sanitizeFilename('..')).toBe('archivo');
    expect(sanitizeFilename('')).toBe('archivo');
  });

  it('acorta a 255 caracteres conservando la extensión', () => {
    const name = sanitizeFilename(`${'a'.repeat(400)}.tar.gz`);
    expect(name.length).toBe(255);
    expect(name.endsWith('.gz')).toBe(true);
  });
});

describe('títulos por omisión', () => {
  it('un archivo se titula con su nombre sin extensión', () => {
    expect(titleFromFilename('Diapositivas clase 2.pdf')).toBe('Diapositivas clase 2');
    expect(titleFromFilename('LEEME')).toBe('LEEME');
    expect(titleFromFilename('.env')).toBe('.env');
  });

  it('un enlace se titula con su dominio y ruta', () => {
    expect(titleFromUrl('https://docs.claude.com/es/docs/hooks/')).toBe('docs.claude.com/es/docs/hooks');
    expect(titleFromUrl('https://example.com/')).toBe('example.com');
  });
});

describe('isInlineType', () => {
  it('solo PDF e imágenes rasterizadas se abren en el navegador', () => {
    expect(isInlineType('application/pdf')).toBe(true);
    expect(isInlineType('image/png')).toBe(true);
    expect(isInlineType('IMAGE/JPEG')).toBe(true);
  });

  it('SVG, HTML, ZIP y lo desconocido solo se descargan', () => {
    expect(isInlineType('image/svg+xml')).toBe(false);
    expect(isInlineType('text/html; charset=utf-8')).toBe(false);
    expect(isInlineType('application/zip')).toBe(false);
    expect(isInlineType('application/octet-stream')).toBe(false);
  });
});
