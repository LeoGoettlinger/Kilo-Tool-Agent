/**
 * page-factory.ts: This module is responsible for setting and managing instances of pages.
 * It provides a centralized way to set and access pages, ensuring that each test has a clean, isolated page instance.
 * This helps to maintain the state and context of each test independently, improving test reliability and debugging.
 * It also includes functions for switching between pages, closing pages, and reverting to the default page.
 */
import { BrowserContext, JSHandle, Page, Request, Response } from '@playwright/test';
import { GotoOptions, NavigationOptions, SwitchPageOptions, WaitForFunctionArg, WaitForFunctionOptions, WaitForRequestOptions, WaitForRequestTarget, WaitForResponseOptions, WaitForResponseTarget, WaitForURLOptions, WaitForURLTarget } from '../types/optional-parameter-types';
/**
 * Returns the current Page.
 * @returns {Page} The current Page.
 */
export declare function getPage(): Page;
export declare function getContext(): BrowserContext;
/**
 * Sets the current Page.
 * @param {Page} pageInstance - The Page instance to set as the current Page.
 */
export declare function setPage(pageInstance: Page): void;
/**
 * Returns an array of all pages within the current context.
 * @returns {Page[]} An array of Page objects.
 */
export declare function getAllPages(): Page[];
/**
 * Switches to a different page by its index (1-based).
 * If the desired page isn't immediately available, this function will wait and retry for up to 'SMALL_TIMEOUT' ms.
 * @param {number} winNum - The index of the page to switch to.
 * @throws {Error} If the desired page isn't found within 'SMALL_TIMEOUT' ms.
 */
export declare function switchPage(winNum: number, options?: SwitchPageOptions): Promise<void>;
/**
 * Switches back to the default page (the first one).
 */
export declare function switchToDefaultPage(): Promise<void>;
/**
 * Closes a page by its index (1-based).
 * If no index is provided, the current page is closed.
 * If there are other pages open, it will switch back to the default page (Intial Page 1) if available.
 * @param {number} winNum - The index of the page to close.
 */
export declare function closePage(winNum?: number): Promise<void>;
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
export declare function gotoURL(path: string, options?: GotoOptions): Promise<null | Response>;
/**
 * Returns the URL of the page.
 * @param {NavigationOptions} [options] - Optional navigation options.
 * @returns {Promise<string>} - The URL of the page.
 */
export declare function getURL(options?: NavigationOptions): Promise<string>;
/**
 * Waits for a specific page load state.
 * @param {NavigationOptions} options - The navigation options.
 */
export declare function waitForPageLoadState(options?: NavigationOptions): Promise<void>;
/**
 * Reloads the current page.
 * @param {NavigationOptions} options - The navigation options.
 */
export declare function reloadPage(options?: NavigationOptions): Promise<void>;
/**
 * Navigates back to the previous page.
 * @param {NavigationOptions} options - The navigation options.
 */
export declare function goBack(options?: NavigationOptions): Promise<void>;
/**
 * Waits for the page to navigate to a URL matching the given string, glob pattern, RegExp, or predicate.
 * Useful for SPA client-side route changes and redirect chains that `waitForPageLoadState` cannot detect.
 * @param {WaitForURLTarget} url - The URL string/glob/RegExp/predicate to wait for.
 * @param {WaitForURLOptions} [options] - Optional timeout and `waitUntil` options.
 * @returns {Promise<void>} - Resolves once the URL matches.
 */
export declare function waitForURL(url: WaitForURLTarget, options?: WaitForURLOptions): Promise<void>;
/**
 * Waits for a network response matching the given URL, glob pattern, RegExp, or predicate.
 * Useful for asserting an action triggered a specific API call, or letting a response settle before asserting UI.
 * @param {WaitForResponseTarget} urlOrPredicate - The URL/glob/RegExp/predicate to match against responses.
 * @param {WaitForResponseOptions} [options] - Optional timeout options.
 * @returns {Promise<Response>} - The matching response.
 */
export declare function waitForResponse(urlOrPredicate: WaitForResponseTarget, options?: WaitForResponseOptions): Promise<Response>;
/**
 * Waits for a network request matching the given URL, glob pattern, RegExp, or predicate.
 * @param {WaitForRequestTarget} urlOrPredicate - The URL/glob/RegExp/predicate to match against requests.
 * @param {WaitForRequestOptions} [options] - Optional timeout options.
 * @returns {Promise<Request>} - The matching request.
 */
export declare function waitForRequest(urlOrPredicate: WaitForRequestTarget, options?: WaitForRequestOptions): Promise<Request>;
/**
 * Waits until the given function evaluates to a truthy value in the browser context.
 * Useful for arbitrary in-page JS conditions the DOM-state waits cannot express.
 * @param {Function | string} pageFunction - The function (or expression string) to evaluate in the page.
 * @param {WaitForFunctionArg} [arg] - Optional argument passed to `pageFunction`.
 * @param {WaitForFunctionOptions} [options] - Optional timeout and polling options.
 * @returns {Promise<JSHandle>} - A handle to the truthy value the function returned.
 */
export declare function waitForFunction(pageFunction: Parameters<Page['waitForFunction']>[0], arg?: WaitForFunctionArg, options?: WaitForFunctionOptions): Promise<JSHandle>;
/**
 * Waits for a specified amount of time.
 * @param {number} ms - The amount of time to wait in milliseconds.
 */
export declare function wait(ms: number): Promise<void>;
/**
 * Retrieves the size of the browser window. This function uses the `evaluate` method to execute code in the context of the page,
 * allowing it to access the `window` object and retrieve the current window dimensions.
 * @returns A promise that resolves to an object containing the width and height of the window.
 */
export declare function getWindowSize(): Promise<{
    width: number;
    height: number;
}>;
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
export declare function saveStorageState(path?: string): Promise<ReturnType<BrowserContext['storageState']>>;
//# sourceMappingURL=page-utils.d.ts.map