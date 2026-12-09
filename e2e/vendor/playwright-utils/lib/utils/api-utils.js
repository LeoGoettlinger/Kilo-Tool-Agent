"use strict";
/**
 * api-utils.ts: This module provides utility functions for making HTTP API requests in Playwright tests.
 * These helpers wrap the page's `APIRequestContext` (equivalent to the `request` fixture) to perform
 * GET/POST/PUT/PATCH/DELETE calls and return the raw `APIResponse`.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAPIRequestContext = getAPIRequestContext;
exports.getRequest = getRequest;
exports.postRequest = postRequest;
exports.putRequest = putRequest;
exports.patchRequest = patchRequest;
exports.deleteRequest = deleteRequest;
const page_utils_1 = require("./page-utils");
/**
 * Retrieves the APIRequestContext from the current page equivalent to request from playwright fixture.
 * @returns {APIRequestContext} The Playwright API request context.
 */
function getAPIRequestContext() {
    return (0, page_utils_1.getPage)().request;
}
/**
 * Performs a GET request to the specified URL.
 * @param {string} url - The URL to send the GET request to.
 * @param {Parameters<APIRequestContext['get']>[1]} options - Optional parameters for the GET request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
async function getRequest(url, options) {
    return await getAPIRequestContext().get(url, options);
}
/**
 * Performs a POST request to the specified URL.
 * @param {string} url - The URL to send the POST request to.
 * @param {Parameters<APIRequestContext['post']>[1]} options - Optional parameters for the POST request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
async function postRequest(url, options) {
    return await getAPIRequestContext().post(url, options);
}
/**
 * Performs a PUT request to the specified URL.
 * @param {string} url - The URL to send the PUT request to.
 * @param {Parameters<APIRequestContext['put']>[1]} options - Optional parameters for the PUT request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
async function putRequest(url, options) {
    return await getAPIRequestContext().put(url, options);
}
/**
 * Performs a PATCH request to the specified URL.
 * @param {string} url - The URL to send the PATCH request to.
 * @param {Parameters<APIRequestContext['patch']>[1]} options - Optional parameters for the PATCH request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
async function patchRequest(url, options) {
    return await getAPIRequestContext().patch(url, options);
}
/**
 * Performs a DELETE request to the specified URL.
 * @param {string} url - The URL to send the DELETE request to.
 * @param {Parameters<APIRequestContext['delete']>[1]} options - Optional parameters for the DELETE request.
 * @returns {Promise<APIResponse>} A promise that resolves with the API response.
 */
async function deleteRequest(url, options) {
    return await getAPIRequestContext().delete(url, options);
}
//# sourceMappingURL=api-utils.js.map