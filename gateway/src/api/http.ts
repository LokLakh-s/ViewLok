// The wire conventions of the member and admin API (/lokview-api/…), which keeps the shapes of
// JellyCrowd's (JC/Api/*Controller.cs) so that the app only changes its address:
//   - JSON in PascalCase, null properties left out (Jellyfin's MVC options: DefaultIgnoreCondition
//     WhenWritingNull, Jellyfin.Server/Extensions/ApiServiceCollectionExtensions.cs:137-156);
//   - request bodies and query names read without regard to case, numbers also from strings
//     (ASP.NET's web defaults kept there: PropertyNameCaseInsensitive, AllowReadingFromString);
//   - refusals as ASP.NET writes them: BadRequest("…") / StatusCode(403, "…") / Conflict("…") as a
//     JSON string, NotFound() and Problem(detail) as ProblemDetails, filters' 403 and 429 bare.

import type { FastifyReply, FastifyRequest } from 'fastify';
import { normalizeId } from '../jellyfin.js';

const JSON_TYPE = 'application/json; charset=utf-8';

/** JSON without null properties (array entries are kept), as Jellyfin serializes. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, function (this: unknown, _key, v) {
    return v === null && !Array.isArray(this) ? undefined : v;
  });
}

export function ok(reply: FastifyReply, value: unknown): FastifyReply {
  return reply.code(200).type(JSON_TYPE).send(toJson(value));
}

export function noContent(reply: FastifyReply): FastifyReply {
  return reply.code(204).send();
}

/** A status with no body (the filters' 403 and 429, an anonymous call's 401). */
export function bare(reply: FastifyReply, status: number): FastifyReply {
  return reply.code(status).send();
}

/** BadRequest("…"), StatusCode(403, "…"), Conflict("…"): the message as a JSON string. */
export function message(reply: FastifyReply, status: number, text: string): FastifyReply {
  return reply.code(status).type(JSON_TYPE).send(JSON.stringify(text));
}

const TITLES: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 500: 'An error occurred while processing your request.',
  503: 'Service Unavailable',
};

/** ASP.NET's ProblemDetails: NotFound() (no detail) or Problem(detail, status). */
export function problem(reply: FastifyReply, status: number, detail?: string): FastifyReply {
  const body: Record<string, unknown> = { title: TITLES[status] ?? 'Error', status };
  if (detail !== undefined) body.detail = detail;
  return reply.code(status).type('application/problem+json; charset=utf-8').send(JSON.stringify(body));
}

export const notFound = (reply: FastifyReply) => problem(reply, 404);

// ---- reading requests

type Bag = Record<string, unknown>;
const isObject = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A property of a JSON object, its name matched without regard to case. */
export function field(source: unknown, name: string): unknown {
  if (!isObject(source)) return undefined;
  if (name in source) return source[name];
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(source)) if (k.toLowerCase() === lower) return v;
  return undefined;
}

/** The request's JSON body when it is an object, else null (absent, or another JSON type). */
export function body(req: FastifyRequest): Bag | null {
  return isObject(req.body) ? req.body : null;
}

/** A query parameter, its name matched without regard to case; the first value when repeated. */
export function query(req: FastifyRequest, name: string): string | undefined {
  const q = isObject(req.query) ? req.query : {};
  const v = field(q, name);
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : undefined;
  return typeof v === 'string' ? v : undefined;
}

export class BindingError extends Error {
  constructor(readonly field: string) {
    super(`The value of '${field}' is not valid.`);
    this.name = 'BindingError';
  }
}

const INT32 = /^\s*[+-]?\d+\s*$/;

/** An int from JSON (a number, or a string of digits); undefined when absent or null. */
export function intField(source: unknown, name: string): number | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' && INT32.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < -(2 ** 31) || n >= 2 ** 31) throw new BindingError(name);
  return n;
}

/** A string from JSON; undefined when absent or null; refuses other types. */
export function stringField(source: unknown, name: string): string | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new BindingError(name);
  return v;
}

/** A bool from JSON; undefined when absent or null; refuses other types (System.Text.Json). */
export function boolField(source: unknown, name: string): boolean | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new BindingError(name);
  return v;
}

/** A list of strings from JSON; undefined when absent or null. */
export function stringListField(source: unknown, name: string): (string | null)[] | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' || x === null)) throw new BindingError(name);
  return v as (string | null)[];
}

/** A list of GUIDs from JSON, normalized; undefined when absent or null. */
export function guidListField(source: unknown, name: string): string[] | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v)) throw new BindingError(name);
  return v.map((x) => {
    const id = typeof x === 'string' ? normalizeId(x) : null;
    if (!id) throw new BindingError(name);
    return id;
  });
}

/** A DateTime from JSON as an ISO string (UTC when no zone is given); undefined when absent or null. */
export function dateField(source: unknown, name: string): string | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new BindingError(name);
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new BindingError(name);
  return new Date(t).toISOString();
}

/** A query int ([FromQuery] int?): undefined when absent or empty. */
export function queryInt(req: FastifyRequest, name: string): number | undefined {
  const v = query(req, name);
  if (v === undefined || v.trim() === '') return undefined;
  if (!INT32.test(v)) throw new BindingError(name);
  const n = Number(v);
  if (n < -(2 ** 31) || n >= 2 ** 31) throw new BindingError(name);
  return n;
}

/** A query double ([FromQuery] double?): undefined when absent or empty. */
export function queryDouble(req: FastifyRequest, name: string): number | undefined {
  const v = query(req, name);
  if (v === undefined || v.trim() === '') return undefined;
  const n = Number(v.trim());
  if (!Number.isFinite(n)) throw new BindingError(name);
  return n;
}

/** A query bool ([FromQuery] bool, false when absent): "true"/"false" without regard to case. */
export function queryBool(req: FastifyRequest, name: string): boolean {
  const v = query(req, name);
  if (v === undefined || v === '') return false;
  const l = v.trim().toLowerCase();
  if (l === 'true') return true;
  if (l === 'false') return false;
  throw new BindingError(name);
}

/** A route's {x:int} segment: the int, or null when it is not one (ASP.NET: no route, 404). */
export function routeInt(value: string | undefined): number | null {
  if (value === undefined || !/^[+-]?\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= -(2 ** 31) && n < 2 ** 31 ? n : null;
}

/** A route's {x:guid} segment, normalized; null when it is not one (404). */
export function routeGuid(value: string | undefined): string | null {
  if (value === undefined) return null;
  const v = value.replace(/^\{(.*)\}$/, '$1').replace(/^\((.*)\)$/, '$1');
  return normalizeId(v);
}

// ---- numbers as .NET rounds them

/**
 * Math.Round(value, digits) as .NET 9 computes it (Math.cs:1358-1372, dotnet/runtime v9.0.0): the
 * value times 10^digits, rounded to an integer with a midpoint going to the even neighbour, divided
 * back. Same IEEE doubles, so the same result (7.35 × 10 is 73.5 exactly: 7.4; 1.005 × 100 is
 * 100.4999…: 1).
 */
export function roundEven(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let r: number;
  if (diff > 0.5) r = floor + 1;
  else if (diff < 0.5) r = floor;
  else r = floor % 2 === 0 ? floor : floor + 1;
  return r / factor;
}

/** Math.Round(value, MidpointRounding.AwayFromZero), to an integer. */
export function roundAway(value: number): number {
  // .NET 9's own (Math.cs, Round(double, MidpointRounding)): Truncate(value + CopySign(0.49999999999999994, value)).
  return Math.trunc(value + (Object.is(value, -0) || value < 0 ? -0.49999999999999994 : 0.49999999999999994));
}
