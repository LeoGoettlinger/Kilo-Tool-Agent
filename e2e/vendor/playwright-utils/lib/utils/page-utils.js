"use strict";
/**
 * page-factory.ts: This module is responsible for setting and managing instances of pages.
 * It provides a centralized way to set and access pages, ensuring that each test has a clean, isolated page instance.
 * This helps to maintain the state and context of each test independently, improving test reliability and debugging.
 * It also includes functions for switching between pages, closing pages, and reverting to the default page.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPage = getPage;
exports.getContext = getContext;
exports.setPage = setPage;
exports.getAllPages = getAllPages;
exports.switchPage = switchPage;
exports.switchToDefaultPage = switchToDefaultPage;
exports.closePage = closePage;
exports.gotoURL = gotoURL;
exports.getURL = getURL;
exports.waitForPageLoadState = waitForPageLoadState;
exports.reloadPage = reloadPage;
exports.goBack = goBack;
exports.waitForURL = waitForURL;
exports.waitForResponse = waitForResponse;
exports.waitForRequest = waitForRequest;
exports.waitForFunction = waitForFunction;
exports.wait = wait;
exports.getWindowSize = getWindowSize;
exports.saveStorageState = saveStorageState;
const timeouts_1 = require("../constants/timeouts");
const test_1 = require("@playwright/test");
const loadstate_1 = require("../constants/loadstate");
const custom_logger_1 = require("../setup/custom-logger");
const option_utils_1 = require("./option-utils");
let page;
/**
 * Returns the current Page.
 * @returns {Page} The current Page.
 */
function getPage() {
    return page;
}
function getContext() {
    return page.context();
}
/**
 * Sets the current Page.
 * @param {Page} pageInstance - The Page instance to set as the current Page.
 */
function setPage(pageInstance) {
    page = pageInstance;
}
/**
 * Returns an array of all pages within the current context.
 * @returns {Page[]} An array of Page objects.
 */
function getAllPages() {
    return page.context().pages();
}
/**
 * Switches to a different page by its index (1-based).
 * If the desired page isn't immediately available, this function will wait and retry for up to 'SMALL_TIMEOUT' ms.
 * @param {number} winNum - The index of the page to switch to.
 * @throws {Error} If the desired page isn't found within 'SMALL_TIMEOUT' ms.
 */
async function switchPage(winNum, options) {
    const startTime = Date.now();
    const timeoutInMs = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
    // Wait until the desired page number exists or timeout is reached
    while (getAllPages().length < winNum && Date.now() - startTime < timeoutInMs) {
        // eslint-disable-next-line no-restricted-syntax
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    // Assert that the desired page number exists
    (0, test_1.expect)(getAllPages().length, `Page number ${winNum} not found after ${timeoutInMs} ms`).toBeGreaterThanOrEqual(winNum);
    // Switch to the desired page and wait for it to load
    const pageInstance = getAllPages()[winNum - 1];
    await pageInstance.waitForLoadState(options?.loadState ?? 'load');
    setPage(pageInstance);
}
/**
 * Switches back to the default page (the first one).
 */
async function switchToDefaultPage() {
    const allPages = getAllPages();
    const noOfWindows = allPages.length;
    if (noOfWindows > 0) {
        const pageInstance = allPages[0];
        await pageInstance.bringToFront();
        setPage(pageInstance);
    }
}
/**
 * Closes a page by its index (1-based).
 * If no index is provided, the current page is closed.
 * If there are other pages open, it will switch back to the default page (Intial Page 1) if available.
 * @param {number} winNum - The index of the page to close.
 */
async function closePage(winNum) {
    if (winNum === undefined) {
        await page.close();
        await switchToDefaultPage();
        return;
    }
    (0, test_1.expect)(Number.isInteger(winNum) && winNum > 0, 'Window number must be a positive integer').toBe(true);
    const allPages = getAllPages();
    const noOfWindows = allPages.length;
    (0, test_1.expect)(winNum, `Window number ${winNum} is out of range; only ${noOfWindows} page(s) open`).toBeLessThanOrEqual(noOfWindows);
    const pageInstance = allPages[winNum - 1];
    await pageInstance.close();
    await switchToDefaultPage();
}
/**
 * 1. Navigations: This section contains functions for navigating within a web page or between web pages.
 * These functions include going to a URL, waiting for a page to load, reloading a page, and going back to a previous page.
 */
/**
 * Navigates to the specified URL.
 * @param {string} path - The URL to navigate to.
 * @param {GotoOptions} options - The navigation options.
 * @returns {Promise<null | Response>} - The navigation response or null if no response.
 */
async function gotoURL(path, options = { waitUntil: (0, loadstate_1.getDefaultLoadState)() }) {
    return await getPage().goto(path, options);
}
/**
 * Returns the URL of the page.
 * @param {NavigationOptions} [options] - Optional navigation options.
 * @returns {Promise<string>} - The URL of the page.
 */
async function getURL(options = { waitUntil: 'load' }) {
    try {
        await waitForPageLoadState(options);
        return getPage().url();
    }
    catch (error) {
        custom_logger_1.logger.error(`getURL- ${error instanceof Error ? error.message : String(error)}`);
        return '';
    }
}
/**
 * Waits for a specific page load state.
 * @param {NavigationOptions} options - The navigation options.
 */
async function waitForPageLoadState(options) {
    let waitUntil = (0, loadstate_1.getDefaultLoadState)();
    if (options?.waitUntil && options.waitUntil !== 'commit') {
        waitUntil = options.waitUntil;
    }
    await getPage().waitForLoadState(waitUntil, (0, option_utils_1.getPlaywrightTimeoutOptions)(options));
}
/**
 * Reloads the current page.
 * @param {NavigationOptions} options - The navigation options.
 */
async function reloadPage(options) {
    // `reload()` already resolves once the navigation completes, so an extra unbounded
    // `waitForEvent('framenavigated')` is redundant.
    await getPage().reload(options);
    await waitForPageLoadState(options);
}
/**
 * Navigates back to the previous page.
 * @param {NavigationOptions} options - The navigation options.
 */
async function goBack(options) {
    // `goBack()` already resolves once navigation completes (or immediately with null when there
    // is no history). The previous `waitForEvent('framenavigated')` had no timeout and would hang
    // until the test timeout whenever `goBack()` produced no navigation.
    await getPage().goBack(options);
    await waitForPageLoadState(options);
}
/**
 * Waits for the page to navigate to a URL matching the given string, glob pattern, RegExp, or predicate.
 * Useful for SPA client-side route changes and redirect chains that `waitForPageLoadState` cannot detect.
 * @param {WaitForURLTarget} url - The URL string/glob/RegExp/predicate to wait for.
 * @param {WaitForURLOptions} [options] - Optional timeout and `waitUntil` options.
 * @returns {Promise<void>} - Resolves once the URL matches.
 */
async function waitForURL(url, options) {
    await getPage().waitForURL(url, options);
}
/**
 * Waits for a network response matching the given URL, glob pattern, RegExp, or predicate.
 * Useful for asserting an action triggered a specific API call, or letting a response settle before asserting UI.
 * @param {WaitForResponseTarget} urlOrPredicate - The URL/glob/RegExp/predicate to match against responses.
 * @param {WaitForResponseOptions} [options] - Optional timeout options.
 * @returns {Promise<Response>} - The matching response.
 */
async function waitForResponse(urlOrPredicate, options) {
    return getPage().waitForResponse(urlOrPredicate, options);
}
/**
 * Waits for a network request matching the given URL, glob pattern, RegExp, or predicate.
 * @param {WaitForRequestTarget} urlOrPredicate - The URL/glob/RegExp/predicate to match against requests.
 * @param {WaitForRequestOptions} [options] - Optional timeout options.
 * @returns {Promise<Request>} - The matching request.
 */
async function waitForRequest(urlOrPredicate, options) {
    return getPage().waitForRequest(urlOrPredicate, options);
}
/**
 * Waits until the given function evaluates to a truthy value in the browser context.
 * Useful for arbitrary in-page JS conditions the DOM-state waits cannot express.
 * @param {Function | string} pageFunction - The function (or expression string) to evaluate in the page.
 * @param {WaitForFunctionArg} [arg] - Optional argument passed to `pageFunction`.
 * @param {WaitForFunctionOptions} [options] - Optional timeout and polling options.
 * @returns {Promise<JSHandle>} - A handle to the truthy value the function returned.
 */
async function waitForFunction(pageFunction, arg, options) {
    return getPage().waitForFunction(pageFunction, arg, options);
}
/**
 * Waits for a specified amount of time.
 * @param {number} ms - The amount of time to wait in milliseconds.
 */
async function wait(ms) {
    // eslint-disable-next-line playwright/no-wait-for-timeout
    await getPage().waitForTimeout(ms);
}
/**
 * Retrieves the size of the browser window. This function uses the `evaluate` method to execute code in the context of the page,
 * allowing it to access the `window` object and retrieve the current window dimensions.
 * @returns A promise that resolves to an object containing the width and height of the window.
 */
async function getWindowSize() {
    return await getPage().evaluate(() => {
        return {
            width: window.innerWidth,
            height: window.innerHeight,
        };
    });
}
/**
 * Saves the storage state of the current page.
 *
 * This function captures the storage state of the page, which includes cookies,
 * local storage, and session storage. The state can be saved to a file if a path is provided.
 *
 * @param {string} [path] - The optional file path where the storage state will be saved.
 * If not provided, the state will only be returned but not saved to a file.
 *
 * @returns {Promise<ReturnType<BrowserContext['storageState']>>} - A promise that resolves to the storage state.
 *
 * @example
 *
 * // Save storage state to a file
 * saveStorageState('./state.json');
 *
 * // Get storage state without saving to a file
 * const state = await saveStorageState();
 *
 * @see {@link https://playwright.dev/docs/api/class-browsercontext#browser-context-storage-state | Playwright BrowserContext.storageState}
 */
async function saveStorageState(path) {
    return await getPage().context().storageState({ path });
}
//# sourceMappingURL=page-utils.js.map