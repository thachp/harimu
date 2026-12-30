/** Test-only JSON Schema checker for `protocol/schemas/v1/`. No runtime use, no extra dependency.
 *  Keywords are the ones those files actually use. An unknown keyword is an error. */

export const DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';

export const SUPPORTED_KEYWORDS = Object.freeze([
  '$schema', '$defs', '$ref', 'description',
  'type', 'const', 'enum',
  'properties', 'required', 'additionalProperties',
  'items', 'prefixItems', 'minItems', 'maxItems', 'uniqueItems',
  'minimum', 'maximum',
  'minLength', 'maxLength', 'pattern', 'format',
  'anyOf', 'oneOf',
]);

const KEYWORDS = new Set(SUPPORTED_KEYWORDS);
const SCHEMA_MAPS = new Set(['properties', '$defs']);
const SCHEMA_LISTS = new Set(['prefixItems', 'anyOf', 'oneOf']);
const SCHEMA_NODES = new Set(['items', 'additionalProperties']);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const chars = value => [...value].length;

function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
}

function typeOk(type, value) {
  if (type === 'object') return isObject(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
}

function resolveRef(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/$defs/')) return undefined;
  const name = ref.slice('#/$defs/'.length);
  return root && isObject(root.$defs) && Object.hasOwn(root.$defs, name) ? root.$defs[name] : undefined;
}

function compilePattern(pattern) {
  try { return new RegExp(pattern); } catch { return null; }
}

/** Structural issues in a schema: unknown keywords, bad regexes, unresolved $ref, required keys missing from properties. */
export function schemaProblems(schema, path = '$', root = schema) {
  if (schema === true || schema === false) return [];
  if (!isObject(schema)) return [`${path} is not a schema object`];
  const errors = [];
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key)) errors.push(`${path} unknown keyword ${key}`);
  }
  if ('pattern' in schema && (typeof schema.pattern !== 'string' || !compilePattern(schema.pattern))) {
    errors.push(`${path} invalid pattern`);
  }
  if ('format' in schema && schema.format !== 'date-time') errors.push(`${path} unsupported format ${schema.format}`);
  if ('$ref' in schema && resolveRef(root, schema.$ref) === undefined) errors.push(`${path} unresolved $ref ${schema.$ref}`);
  if (Array.isArray(schema.required)) {
    const props = isObject(schema.properties) ? schema.properties : {};
    for (const key of schema.required) {
      if (!Object.hasOwn(props, key)) errors.push(`${path} required ${key} missing from properties`);
    }
  }
  for (const key of SCHEMA_MAPS) {
    if (!isObject(schema[key])) continue;
    for (const [name, sub] of Object.entries(schema[key])) errors.push(...schemaProblems(sub, `${path}.${key}.${name}`, root));
  }
  for (const key of SCHEMA_LISTS) {
    if (!Array.isArray(schema[key])) continue;
    schema[key].forEach((sub, i) => errors.push(...schemaProblems(sub, `${path}.${key}[${i}]`, root)));
  }
  for (const key of SCHEMA_NODES) {
    if (schema[key] !== undefined && typeof schema[key] !== 'boolean') errors.push(...schemaProblems(schema[key], `${path}.${key}`, root));
  }
  return errors;
}

/** Instance errors for `value` against `schema`. Unknown keywords fail. */
export function problems(schema, value, path = '$', root = schema) {
  if (schema === true) return [];
  if (schema === false) return [`${path} false schema`];
  if (!isObject(schema)) return [`${path} is not a schema object`];
  const errors = [];
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key)) errors.push(`${path} unknown keyword ${key}`);
  }
  if ('$ref' in schema) {
    const target = resolveRef(root, schema.$ref);
    if (target === undefined) errors.push(`${path} unresolved $ref ${schema.$ref}`);
    else errors.push(...problems(target, value, path, root));
  }
  if (schema.anyOf && !schema.anyOf.some(sub => problems(sub, value, path, root).length === 0)) errors.push(`${path} anyOf`);
  if (schema.oneOf && schema.oneOf.filter(sub => problems(sub, value, path, root).length === 0).length !== 1) errors.push(`${path} oneOf`);
  if ('const' in schema && !deepEqual(value, schema.const)) errors.push(`${path} const`);
  if (schema.enum && !schema.enum.some(item => deepEqual(value, item))) errors.push(`${path} enum`);
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} maximum`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && chars(value) < schema.minLength) errors.push(`${path} minLength`);
    if (schema.maxLength !== undefined && chars(value) > schema.maxLength) errors.push(`${path} maxLength`);
    if (schema.pattern) {
      const re = compilePattern(schema.pattern);
      if (!re || !re.test(value)) errors.push(`${path} pattern`);
    }
    if (schema.format === 'date-time' && !(DATE_TIME.test(value) && !Number.isNaN(Date.parse(value)))) errors.push(`${path} format`);
  }
  if (isObject(value)) {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) errors.push(`${path}.${key} required`);
    const props = isObject(schema.properties) ? schema.properties : {};
    for (const [key, sub] of Object.entries(props)) {
      if (Object.hasOwn(value, key)) errors.push(...problems(sub, value[key], `${path}.${key}`, root));
    }
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(props, key)) continue;
      if (schema.additionalProperties === false) errors.push(`${path}.${key} unexpected`);
      else if (schema.additionalProperties !== undefined && schema.additionalProperties !== true) {
        errors.push(...problems(schema.additionalProperties, value[key], `${path}.${key}`, root));
      }
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
    if (schema.uniqueItems) {
      for (let i = 0; i < value.length; i++) {
        if (value.slice(0, i).some(prev => deepEqual(prev, value[i]))) { errors.push(`${path} uniqueItems`); break; }
      }
    }
    const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : [];
    prefix.forEach((sub, i) => { if (i < value.length) errors.push(...problems(sub, value[i], `${path}[${i}]`, root)); });
    if (schema.items) {
      const start = prefix.length;
      value.forEach((item, i) => { if (i >= start) errors.push(...problems(schema.items, item, `${path}[${i}]`, root)); });
    }
  }
  return errors;
}
