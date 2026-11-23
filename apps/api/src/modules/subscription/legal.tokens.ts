/**
 * DI token of the Gafda-wide values of the legal templates (`LEGAL_PARAMS` of @alq/shared).
 * The e2e tests override it with a complete set; production uses the shared constant.
 */
export const LEGAL_PARAMS_TOKEN = Symbol('LEGAL_PARAMS');

/**
 * B18 · DI token of the versions of the legal documents (`LEGAL_VERSIONS` of @alq/shared). The
 * e2e tests override it to publish a new version without touching the real texts.
 */
export const LEGAL_CATALOG_TOKEN = Symbol('LEGAL_CATALOG');
