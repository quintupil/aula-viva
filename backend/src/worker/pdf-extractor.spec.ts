import { describe, expect, it } from 'vitest';
import { tidyPageText } from './pdf-extractor.js';

describe('tidyPageText', () => {
  it('une palabras cortadas con guion, quita espacios de más y deja como mucho una línea en blanco', () => {
    expect(tidyPageText('Un  texto con pala-\nbras   cortadas \r\n\n\n\nOtro párrafo  ')).toBe('Un texto con palabras cortadas\n\nOtro párrafo');
  });

  it('no une un guion seguido de mayúscula (puede ser una lista o un nombre)', () => {
    expect(tidyPageText('fin de línea-\nNueva')).toBe('fin de línea-\nNueva');
  });
});
