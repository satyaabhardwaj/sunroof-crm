import type { Persona } from "./mock-api";

/** Who this build is for, set by build.mjs: Sameer (the Sales Head's whole sales CRM) or one sales manager. */
declare const __PERSONA__: Persona;
export const PERSONA: Persona = __PERSONA__;
export const STORE_PREFIX = "sunrooof-artifact:";
