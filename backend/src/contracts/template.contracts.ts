/**
 * Plantillas de material (fase 2.5, decisión D8): definen la estructura de un tipo de
 * material (niveles), qué recursos acepta cada nivel, qué trabajos se encolan y qué
 * campos tiene la ficha. Ver doc/as-to-be/09-cuadernos-materiales-y-plantillas.md.
 *
 * Los DTOs validan la forma; las reglas que cruzan campos (claves únicas, cambios
 * permitidos en una plantilla en uso) están en content-service/studio/template-rules.ts.
 */
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { JOB_TASKS, type JobTask, SOURCE_KINDS, type SourceKind } from './content.contracts.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const FIELD_TYPES = ['text', 'url', 'number', 'date'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Parsers del temario pegado que conoce el content-service. */
export const OUTLINE_IMPORTERS = ['udemy'] as const;
export type OutlineImporter = (typeof OUTLINE_IMPORTERS)[number];

/** Un nivel de la estructura, de arriba hacia abajo (Sección › Capítulo). */
export interface TemplateLevel {
  /** Identificador del tipo de nodo: `section`, `chapter`, `clase`... */
  kind: string;
  label: string;
  plural: string;
  /** Los nodos del nivel llevan número visible (Sección 3). */
  numbered: boolean;
  /** Recursos que acepta un nodo de este nivel; vacío o ausente: ninguno. */
  sources?: SourceKind[];
  /** Trabajos que se encolan al cargar un recurso en un nodo de este nivel. */
  tasks?: JobTask[];
}

/** Campo de la ficha del material, guardado en `materials.metadata`. */
export interface TemplateField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
}

export interface TemplateView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  icon: string | null;
  codePrefix: string;
  outlineImport: OutlineImporter | null;
  levels: TemplateLevel[];
  fields: TemplateField[];
  /** Plantilla del sistema: de solo lectura. */
  system: boolean;
  /** Cuántos materiales la usan (con uso, sus niveles no se pueden quitar ni renombrar). */
  materials: number;
}

export class TemplateLevelDto implements TemplateLevel {
  @Matches(/^[a-z][a-z0-9_]{0,19}$/, { message: 'El identificador de un nivel va en minúsculas, sin espacios (ej. clase)' })
  kind: string;
  @Transform(trim) @IsString() @MinLength(1, { message: 'Cada nivel necesita un nombre' }) @MaxLength(40) label: string;
  @Transform(trim) @IsString() @MinLength(1, { message: 'Cada nivel necesita un nombre en plural' }) @MaxLength(40)
  plural: string;
  @IsBoolean() numbered: boolean;
  @IsOptional() @IsArray() @IsIn(SOURCE_KINDS, { each: true }) sources?: SourceKind[];
  @IsOptional() @IsArray() @IsIn(JOB_TASKS, { each: true }) tasks?: JobTask[];
}

export class TemplateFieldDto implements TemplateField {
  @Matches(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/, { message: 'La clave de un campo va sin espacios (ej. courseUrl)' }) key: string;
  @Transform(trim) @IsString() @MinLength(1, { message: 'Cada campo necesita un nombre' }) @MaxLength(60) label: string;
  @IsIn(FIELD_TYPES) type: FieldType;
  @IsOptional() @IsBoolean() required?: boolean;
}

export class CreateTemplateDto {
  @Matches(/^[a-z][a-z0-9-]{1,39}$/, {
    message: 'La clave va en minúsculas, con guiones y sin espacios (ej. curso-platzi)',
  })
  key: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(16) icon?: string;
  @Matches(/^[A-Z]{2,5}$/, { message: 'El prefijo del código son 2 a 5 letras mayúsculas (ej. PL)' }) codePrefix: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsIn(OUTLINE_IMPORTERS) outlineImport?: OutlineImporter | null;
  @IsArray() @ArrayMinSize(1, { message: 'La plantilla necesita al menos un nivel' }) @ArrayMaxSize(4)
  @ValidateNested({ each: true }) @Type(() => TemplateLevelDto)
  levels: TemplateLevelDto[];
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TemplateFieldDto) fields: TemplateFieldDto[];
}

export class UpdateTemplateDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(16) icon?: string;
  @IsOptional() @Matches(/^[A-Z]{2,5}$/, { message: 'El prefijo del código son 2 a 5 letras mayúsculas (ej. PL)' })
  codePrefix?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsIn(OUTLINE_IMPORTERS) outlineImport?: OutlineImporter | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(4)
  @ValidateNested({ each: true }) @Type(() => TemplateLevelDto)
  levels?: TemplateLevelDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TemplateFieldDto)
  fields?: TemplateFieldDto[];
}
