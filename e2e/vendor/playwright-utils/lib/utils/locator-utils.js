"use strict";
/**
 * locator-utils.ts: This module provides utility functions for handling and manipulating locators in Playwright.
 * These utilities make it easier to interact with elements on the page, providing a layer of abstraction over Playwright's built-in locator methods.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLocator = getLocator;
exports.getVisibleLocator = getVisibleLocator;
exports.getLocatorByTestId = getLocatorByTestId;
exports.getLocatorByText = getLocatorByText;
exports.getLocatorByRole = getLocatorByRole;
exports.getLocatorByLabel = getLocatorByLabel;
exports.getLocatorByPlaceholder = getLocatorByPlaceholder;
exports.getLocatorByTitle = getLocatorByTitle;
exports.getLocatorByAltText = getLocatorByAltText;
exports.getAllLocators = getAllLocators;
exports.getFrame = getFrame;
exports.getFrameLocator = getFrameLocator;
exports.getLocatorInFrame = getLocatorInFrame;
const page_utils_1 = require("./page-utils");
const loadstate_1 = require("../constants/loadstate");
const element_utils_1 = require("./element-utils");
const option_utils_1 = require("./option-utils");
/**
 * 1. Locators: This section contains functions and definitions related to locators.
 * Locators are used to find and interact with elements on the page.
 */
/**
 * Returns a Locator that matches **all** elements matching the given selector.
 * The locator is lazy and resolves to every matching element on the page, not just the first.
 * Use `.first()`, `.last()`, or `.nth(index)` to narrow down to a single element.
 * @param {string | Locator} input - A CSS/XPath selector string or an existing Locator.
 * @param {LocatorOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - A Locator representing all matching elements.
 */
function getLocator(input, options) {
    const locator = typeof input === 'string' ? (0, page_utils_1.getPage)().locator(input, (0, option_utils_1.getPlaywrightLocatorOptions)(options)) : input;
    return (0, option_utils_1.applyVisibleFilter)(locator, options);
}
/**
 * Returns a locator pointing to only visible element based on the input provided.
 * By default, it returns locators that are visible. This behavior can be customized
 * via the `options` parameter, allowing for more specific locator configurations.
 *
 * @param input - The selector string or Locator object to identify the element.
 * @param options - Optional. Configuration options for the locator. Use `{ onlyVisible: false }`
 * to include non-visible elements in the locator's search criteria.
 * @returns A `Locator` instance pointing to an element that matches the specified
 * criteria, prioritizing visibility unless overridden by `options`.
 */
function getVisibleLocator(input, options) {
    return getLocator(input, { ...loadstate_1.defaultVisibleOnlyOption, ...options });
}
/**
 * Returns a Locator for the configured test ID attribute via `page.getByTestId()`.
 * The attribute name is `use.testIdAttribute` in `playwright.config.ts`. Playwright's
 * upstream default is `data-testid`; this library sets `data-qa-id` in
 * `AnacondaProjectDefaults` — spread that in consumer configs so this helper resolves
 * `data-qa-id` elements. For other `data-*` attributes (e.g. `data-testid` when it is
 * not the configured attribute), use `getLocator()` with a CSS selector instead.
 * @param testId - Value of the configured test ID attribute (not a CSS selector).
 * @param options - Optional visibility filter. Set `{ onlyVisible: true }` to restrict
 * matches to visible elements only.
 * @returns Locator matching elements with that attribute value.
 */
function getLocatorByTestId(testId, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByTestId(testId), options);
}
/**
 * Returns a Locator object with a specific text.
 * @param {string | RegExp} text - The text to create the Locator from.
 * @param {GetByTextOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByText(text, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByText(text, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns a Locator object with a specific role.
 * @param {GetByRoleTypes} role - The role to create the Locator from.
 * @param {GetByRoleOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByRole(role, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByRole(role, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns a Locator object with a specific label.
 * @param {string | RegExp} text - The label text to create the Locator from.
 * @param {GetByLabelOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByLabel(text, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByLabel(text, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns a Locator object with a specific placeholder.
 * @param {string | RegExp} text - The place holder text to create the Locator from.
 * @param {GetByPlaceholderOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByPlaceholder(text, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByPlaceholder(text, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns a Locator object matching elements by their `title` attribute.
 * @param {string | RegExp} text - The title text to create the Locator from.
 * @param {GetByTitleOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByTitle(text, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByTitle(text, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns a Locator object matching elements by their `alt` text (e.g. images).
 * @param {string | RegExp} text - The alt text to create the Locator from.
 * @param {GetByAltTextOptions} options - Optional parameters for the Locator.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorByAltText(text, options) {
    return (0, option_utils_1.applyVisibleFilter)((0, page_utils_1.getPage)().getByAltText(text, (0, option_utils_1.getPlaywrightVisibleOptions)(options)), options);
}
/**
 * Returns all Locator objects based on the input provided.
 * @param {string | Locator} input - The input to create the Locators from.
 * @param {LocatorOptions} options - Optional parameters for the Locators.
 * @returns {Promise<Locator[]>} - The created Locator objects.
 */
async function getAllLocators(input, options) {
    await (0, element_utils_1.waitForFirstElementToBeAttached)(input, options);
    return getLocator(input, options).all();
}
/**
 * 2. Frames: This section contains functions and definitions related to frames.
 * Frames are used to handle and interact with iframes or frames within the web page.
 */
/**
 * Returns a Frame object based on the provided frame selector options. If the frame is not found, an error is thrown unless the 'force' option is set to true.
 * @param {FrameOptions} frameSelector - The options to identify the frame.
 * @param {{ force?: boolean }} options - Additional options for frame retrieval.
 * - force (boolean): If true, returns the frame (or null) without throwing an error if the frame is not found.
 * @returns {null | Frame} - The Frame object if found, otherwise null (if 'force' is true).
 * @throws {Error} - Throws an error if the frame is not found and 'force' is false.
 */
function getFrame(frameSelector, options = { force: false }) {
    const frame = (0, page_utils_1.getPage)().frame(frameSelector);
    if (options.force) {
        return frame;
    }
    if (!frame) {
        throw new Error(`Frame not found with selector: ${JSON.stringify(frameSelector)}`);
    }
    return frame;
}
/**
 * Returns a FrameLocator object based on the input provided.
 * @param {string | FrameLocator} frameInput - The input to create the FrameLocator from.
 * @returns {FrameLocator} - The created FrameLocator object.
 */
function getFrameLocator(frameInput) {
    return typeof frameInput === 'string' ? (0, page_utils_1.getPage)().frameLocator(frameInput) : frameInput;
}
/**
 * Returns a Locator object within a specific frame based on the input provided.
 * @param {string | FrameLocator} frameInput - The input to create the FrameLocator from.
 * @param {string | Locator} input - The input to create the Locator from, within the frame.
 * @returns {Locator} - The created Locator object.
 */
function getLocatorInFrame(frameInput, input) {
    return getFrameLocator(frameInput).locator(input);
}
//# sourceMappingURL=locator-utils.js.map