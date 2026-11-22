/**
 * DI token of the Gafda-wide values of the legal templates (`LEGAL_PARAMS` of @alq/shared).
 * The e2e tests override it with a complete set; production uses the shared constant.
 */
export const LEGAL_PARAMS_TOKEN = Symbol('LEGAL_PARAMS');
