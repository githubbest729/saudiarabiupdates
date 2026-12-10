/* Compatibility wrapper: some tooling and older deployments still request /sw.js.
 * The real implementation lives in /service-worker.js (the file registered by sw-register.js). */
importScripts('/service-worker.js');
