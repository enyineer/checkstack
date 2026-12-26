/**
 * Test setup for frontend packages: registers Happy DOM and Testing Library.
 *
 * The implementation lives in `@checkstack/test-dom-setup`, a leaf package, so
 * that `@checkstack/ui` and `@checkstack/frontend-api` can use it without a
 * dependency cycle (this package builds on both). Preload it from bunfig.toml:
 *
 * [test]
 * preload = ["@checkstack/test-utils-frontend/setup"]
 */
import "@checkstack/test-dom-setup";
