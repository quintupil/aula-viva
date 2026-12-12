/**
 * Reglas puras del banco de preguntas (fase 6, iteración 1; doc/as-to-be/14-pruebas-y-dominio.md,
 * D13-g): qué preguntas acepta `aula_guardar_preguntas`, cómo se detectan las repetidas y
 * cuántas se piden por trabajo.
 */
import { createHash } from 'node:crypto';
import {
  type ConceptInput,
  GENERATED_QUESTION_TYPES,
  type OptionInput,
  type QuestionInput,
  type QuestionType,
  type SourceRef,
} from '../../contracts/study.contracts.js';

export const LIMITS = {
  questionsPerCall: 30,
  conceptsPerCall: 30,
  conceptsPerQuestion: 5,
  conceptName: 120,
  conceptDescription: 1000,
  stem: 2000,
  explanation: 2000,
  optionText: 500,
  feedback: 1000,
  sourceRefs: 5,
  refText: 200,
} as const;

/** Preguntas por trabajo: por omisión 10, entre 1 y 30. */
export const DEFAULT_QUESTION_COUNT = 10;
export const MAX_QUESTION_COUNT = 30;
export const questionCount = (count: number | undefined): number =>
  Math.min(Math.max(Math.trunc(count ?? DEFAULT_QUESTION_COUNT), 1), MAX_QUESTION_COUNT);

/**
 * Enunciado normalizado para detectar repetidas: sin mayúsculas, tildes, puntuación ni
 * espacios de más. «¿Qué es la linearizabilidad?» y «que es la Linearizabilidad» son la misma.
 */
export function normalizeStem(stem: string): string {
  return stem
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export const stemChecksum = (stem: string): string => createHash('sha256').update(normalizeStem(stem)).digest('hex');

/** Clave de un concepto dentro de su capítulo (el índice único usa `lower(name)`). */
export const conceptKey = (name: string): string => name.trim().toLowerCase();

const clean = (text: string | undefined): string => (text ?? '').replace(/\r\n/g, '\n').trim();

/** Referencias limpias: sin vacías, hasta 5, cada campo acotado. */
export function cleanRefs(refs: SourceRef[] | undefined): SourceRef[] {
  return (refs ?? [])
    .map((r) => ({
      ...(clean(r.pages) ? { pages: clean(r.pages).slice(0, LIMITS.refText) } : {}),
      ...(clean(r.section) ? { section: clean(r.section).slice(0, LIMITS.refText) } : {}),
    }))
    .filter((r) => r.pages || r.section)
    .slice(0, LIMITS.sourceRefs);
}

/** Cuántas alternativas y cuántas correctas acepta cada tipo. */
const OPTION_RULES: Record<(typeof GENERATED_QUESTION_TYPES)[number], { min: number; max: number; correct: (n: number, total: number) => boolean; text: string }> = {
  single_choice: { min: 3, max: 6, correct: (n) => n === 1, text: 'entre 3 y 6 alternativas y exactamente una correcta' },
  multiple_choice: { min: 3, max: 6, correct: (n, total) => n >= 1 && n < total, text: 'entre 3 y 6 alternativas, al menos una correcta y al menos una incorrecta' },
  true_false: { min: 2, max: 2, correct: (n) => n === 1, text: 'exactamente 2 alternativas (Verdadero y Falso) y una correcta' },
};

/**
 * Errores de forma de una entrega. Una entrega con errores no se guarda: el agente corrige y
 * vuelve a llamar. `known` son las claves (`conceptKey`) de los conceptos que ya existen en el
 * capítulo; las preguntas pueden usar esos o los nuevos de la misma entrega.
 */
export function validateQuestionBatch(concepts: ConceptInput[], questions: QuestionInput[], known: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  if (questions.length === 0) errors.push('No hay preguntas.');
  if (questions.length > LIMITS.questionsPerCall) errors.push(`Como máximo ${LIMITS.questionsPerCall} preguntas por llamada.`);
  if (concepts.length > LIMITS.conceptsPerCall) errors.push(`Como máximo ${LIMITS.conceptsPerCall} conceptos por llamada.`);

  const declared = new Set<string>();
  concepts.forEach((c, i) => {
    const where = `Concepto ${i + 1}`;
    const name = clean(c.name);
    if (!name) errors.push(`${where}: falta el nombre.`);
    else if (name.length > LIMITS.conceptName) errors.push(`${where}: el nombre supera los ${LIMITS.conceptName} caracteres.`);
    else if (declared.has(conceptKey(name))) errors.push(`${where}: «${name}» está repetido.`);
    else declared.add(conceptKey(name));
    if (clean(c.description).length > LIMITS.conceptDescription) errors.push(`${where}: la descripción supera los ${LIMITS.conceptDescription} caracteres.`);
  });

  questions.forEach((q, i) => {
    const where = `Pregunta ${i + 1}`;
    const rules = OPTION_RULES[q.type as keyof typeof OPTION_RULES];
    if (!rules) {
      errors.push(`${where}: el tipo «${q.type}» no se acepta; usa ${GENERATED_QUESTION_TYPES.join(', ')}.`);
      return;
    }
    const stem = clean(q.stem);
    if (!stem) errors.push(`${where}: falta el enunciado.`);
    else if (stem.length > LIMITS.stem) errors.push(`${where}: el enunciado supera los ${LIMITS.stem} caracteres.`);
    if (!Number.isInteger(q.difficulty) || q.difficulty < 1 || q.difficulty > 3) errors.push(`${where}: la dificultad va de 1 a 3.`);
    const explanation = clean(q.explanation);
    if (!explanation) errors.push(`${where}: falta la explicación (el complemento que se muestra al responder).`);
    else if (explanation.length > LIMITS.explanation) errors.push(`${where}: la explicación supera los ${LIMITS.explanation} caracteres.`);
    if (cleanRefs(q.sourceRefs).length === 0) errors.push(`${where}: falta al menos una referencia con las páginas donde repasar.`);

    const names = q.concepts.map(clean).filter(Boolean);
    if (names.length === 0) errors.push(`${where}: debe evaluar al menos un concepto.`);
    if (names.length > LIMITS.conceptsPerQuestion) errors.push(`${where}: como máximo ${LIMITS.conceptsPerQuestion} conceptos.`);
    const unknown = names.filter((n) => !declared.has(conceptKey(n)) && !known.has(conceptKey(n)));
    if (unknown.length) errors.push(`${where}: concepto(s) que no existen ni vienen en «conceptos»: ${unknown.map((n) => `«${n}»`).join(', ')}.`);

    const options = q.options;
    const correct = options.filter((o) => o.isCorrect).length;
    if (options.length < rules.min || options.length > rules.max || !rules.correct(correct, options.length)) {
      errors.push(`${where}: ${q.type} lleva ${rules.text} (trae ${options.length} y ${correct} correcta(s)).`);
    }
    const texts = new Set<string>();
    options.forEach((o, j) => {
      const text = clean(o.text);
      const label = `${where}, alternativa ${j + 1}`;
      if (!text) errors.push(`${label}: falta el texto.`);
      else if (text.length > LIMITS.optionText) errors.push(`${label}: el texto supera los ${LIMITS.optionText} caracteres.`);
      else if (texts.has(normalizeStem(text))) errors.push(`${label}: repite otra alternativa.`);
      else texts.add(normalizeStem(text));
      const feedback = clean(o.feedback);
      if (!feedback) errors.push(`${label}: falta el feedback (por qué es correcta o incorrecta).`);
      else if (feedback.length > LIMITS.feedback) errors.push(`${label}: el feedback supera los ${LIMITS.feedback} caracteres.`);
    });
  });
  return errors;
}

/** Una pregunta lista para guardar: textos limpios y su checksum. */
export function cleanQuestion(q: QuestionInput) {
  return {
    type: q.type,
    stem: clean(q.stem),
    difficulty: q.difficulty,
    explanation: clean(q.explanation),
    sourceRefs: cleanRefs(q.sourceRefs),
    concepts: [...new Set(q.concepts.map(clean).filter(Boolean).map(conceptKey))],
    options: q.options.map((o, position) => ({ position, text: clean(o.text), isCorrect: o.isCorrect, feedback: clean(o.feedback) })),
    checksum: stemChecksum(q.stem),
  };
}

export const cleanConcept = (c: ConceptInput) => ({
  name: clean(c.name),
  description: clean(c.description) || null,
  sourceRefs: cleanRefs(c.sourceRefs),
});

/**
 * Errores de una pregunta editada a mano. Usa las mismas reglas que una entrega del agente
 * (`validateQuestionBatch`), con el tipo y los conceptos de la pregunta, y exige las mismas
 * alternativas: no se agregan ni se quitan, porque las pruebas ya hechas guardan sus ids.
 */
export function questionEditErrors(
  current: { type: QuestionType; concepts: readonly string[]; optionIds: readonly string[] },
  dto: Pick<QuestionInput, 'stem' | 'difficulty' | 'explanation' | 'sourceRefs'> & { options: (OptionInput & { id: string })[] },
): string[] {
  const errors: string[] = [];
  const ids = dto.options.map((o) => o.id);
  if (ids.length !== current.optionIds.length || new Set(ids).size !== ids.length || ids.some((id) => !current.optionIds.includes(id))) {
    errors.push('Las alternativas deben ser las mismas de la pregunta: se pueden cambiar, pero no agregar ni quitar.');
  }
  const input: QuestionInput = { ...dto, type: current.type, concepts: [...current.concepts] };
  const known = new Set(current.concepts.map(conceptKey));
  return [...errors, ...validateQuestionBatch([], [input], known).map((e) => e.replace(/^Pregunta 1(, alternativa (\d+))?: /, (_, __, n) => (n ? `Alternativa ${n}: ` : '')))];
}
