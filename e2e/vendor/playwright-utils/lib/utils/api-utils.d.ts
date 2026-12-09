/**
 * api-utils.ts: This module provides utility functions for making HTTP API requests in Playwright tests.
 * These helpers wrap the page's `APIRequestContext` (equivalent to the `request` fixture) to perform
 * GET/POST/PUT/PATCH/DELETE calls and return the raw `APIResponse`.
 */
import { APIRequestContext, APIResponse } from '@playwright/test';
/**
 * Retrieves the APIRequestContext from the current page equivalent to request from playwright fixture.
 * @returns {APIRequestContext} The Playwright API request context.
 */
export declare function getAPIRequestContext(): APIRequestContext;
/**
 * Performs a GET request to the specified URL.
 * @param {string} url - The URL to send the GET request to.
 * @param {Parameters<APIRequestContext['get']>[1]} options - Optional parameters for the GET request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
export declare function getRequest(url: string, options?: Parameters<APIRequestContext['get']>[1]): Promise<APIResponse>;
/**
 * Performs a POST request to the specified URL.
 * @param {string} url - The URL to send the POST request to.
 * @param {Parameters<APIRequestContext['post']>[1]} options - Optional parameters for the POST request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
export declare function postRequest(url: string, options?: Parameters<APIRequestContext['post']>[1]): Promise<APIResponse>;
/**
 * Performs a PUT request to the specified URL.
 * @param {string} url - The URL to send the PUT request to.
 * @param {Parameters<APIRequestContext['put']>[1]} options - Optional parameters for the PUT request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
export declare function putRequest(url: string, options?: Parameters<APIRequestContext['put']>[1]): Promise<APIResponse>;
/**
 * Performs a PATCH request to the specified URL.
 * @param {string} url - The URL to send the PATCH request to.
 * @param {Parameters<APIRequestContext['patch']>[1]} options - Optional parameters for the PATCH request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
export declare function patchRequest(url: string, options?: Parameters<APIRequestContext['patch']>[1]): Promise<APIResponse>;
/**
 * Performs a DELETE request to the specified URL.
 * @param {string} url - The URL to send the DELETE request to.
 * @param {Parameters<APIRequestContext['delete']>[1]} options - Optional parameters for the DELETE request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
export declare function deleteRequest(url: string, options?: Parameters<APIRequestContext['delete']>[1]): Promise<APIResponse>;
//# sourceMappingURL=api-utils.d.ts.map