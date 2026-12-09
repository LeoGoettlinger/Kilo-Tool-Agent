"use strict";
/**
 * AssertUtils.ts: This module contains utility functions for assertions in tests.
 * All expect assertions will dynamically wait until either the expect timeout specified in the
 * playwright.config is reached or the condition becomes true.
 * @module AssertUtils
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeRegExp = escapeRegExp;
exports.assertAllSoftAssertions = assertAllSoftAssertions;
exports.expectElementToBeHidden = expectElementToBeHidden;
exports.expectElementToBeVisible = expectElementToBeVisible;
exports.expectElementToBeAttached = expectElementToBeAttached;
exports.expectElementToBeInViewport = expectElementToBeInViewport;
exports.expectElementNotToBeInViewport = expectElementNotToBeInViewport;
exports.expectElementToBeChecked = expectElementToBeChecked;
exports.expectElementNotToBeChecked = expectElementNotToBeChecked;
exports.expectElementToBeDisabled = expectElementToBeDisabled;
exports.expectElementToBeEnabled = expectElementToBeEnabled;
exports.expectElementToBeEditable = expectElementToBeEditable;
exports.expectElementToHaveText = expectElementToHaveText;
exports.expectElementNotToHaveText = expectElementNotToHaveText;
exports.expectElementToContainText = expectElementToContainText;
exports.expectElementNotToContainText = expectElementNotToContainText;
exports.expectElementToHaveValue = expectElementToHaveValue;
exports.expectElementToHaveValues = expectElementToHaveValues;
exports.expectElementValueToBeEmpty = expectElementValueToBeEmpty;
exports.expectElementValueNotToBeEmpty = expectElementValueNotToBeEmpty;
exports.expectElementToHaveAttribute = expectElementToHaveAttribute;
exports.expectElementToContainAttribute = expectElementToContainAttribute;
exports.expectElementToHaveCount = expectElementToHaveCount;
exports.expectElementToHaveClass = expectElementToHaveClass;
exports.expectElementToHaveCSS = expectElementToHaveCSS;
exports.expectElementToHaveId = expectElementToHaveId;
exports.expectPageToHaveURL = expectPageToHaveURL;
exports.expectPageToContainURL = expectPageToContainURL;
exports.expectPageToHaveTitle = expectPageToHaveTitle;
exports.expectPageSizeToBeEqualTo = expectPageSizeToBeEqualTo;
exports.expectAlertToHaveText = expectAlertToHaveText;
exports.expectAlertToMatchText = expectAlertToMatchText;
const test_1 = require("@playwright/test");
const locator_utils_1 = require("./locator-utils");
const page_utils_1 = require("./page-utils");
const action_utils_1 = require("./action-utils");
const option_utils_1 = require("./option-utils");
/**
 * Returns an Expect object configured with the given soft option.
 * @param {SoftOption} options - The soft option to configure the Expect object with.
 * @returns {Expect} - The configured Expect object.
 */
function getExpectWithSoftOption(options) {
    return test_1.expect.configure({ soft: options?.soft });
}
/**
 * Escapes regex metacharacters in a string so it can be matched as a literal substring
 * inside `new RegExp()`. Without this, characters common in URLs and attribute values
 * (`.`, `?`, `/`, `(`, `[`, ...) either match too loosely or throw `SyntaxError`.
 *
 * `expectPageToContainURL` and `expectElementToContainAttribute` treat a string argument
 * as a regex source (not auto-escaped) — wrap a literal value in `new RegExp(escapeRegExp(value))`
 * when it may contain regex metacharacters and you want an exact substring match.
 * @param {string} value - The raw string to escape.
 * @returns {string} - The escaped string, safe to pass to `new RegExp()`.
 */
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function buildRegExpFromSource(source, assertionName) {
    try {
        return new RegExp(source);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`${assertionName} received an invalid regular-expression source string. ` +
            'String arguments are interpreted as regex sources; for literal matching, ' +
            'pass new RegExp(escapeRegExp(value)). ' +
            `Original error: ${message}`);
    }
}
/**
 * Returns a Locator object and an Expect object configured with the given soft option.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions & Partial<ExpectTextOptions>} options - Assertion configuration, including message, timeout, soft mode, and text matcher options.
 * @returns {Object} - An object containing the Locator, Expect object, assertion message, and matcher options.
 */
function getLocatorAndAssert(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    const assert = getExpectWithSoftOption(options);
    const expectOptions = (0, option_utils_1.getPlaywrightExpectOptions)(options);
    const message = (0, option_utils_1.getPlaywrightExpectMessage)(options);
    return { assert, expectOptions, locator, message };
}
/**
 * Use this function to assert all the soft assertions.
 * @param {TestInfo} testInfo - The TestInfo object containing the test's information.
 */
function assertAllSoftAssertions(testInfo) {
    (0, test_1.expect)(testInfo.errors).toHaveLength(0);
}
/**
 * 1. Locator Assertions: This section contains functions that perform assertions on specific locators.
 * These functions check for various conditions such as visibility, presence in the DOM, text content, etc.
 */
/**
 * Asserts that the given element is not present in the DOM or is Hidden.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeHidden(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeHidden(expectOptions);
}
/**
 * Asserts that the given element is present in the DOM and visible.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeVisible(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeVisible(expectOptions);
}
/**
 * Asserts that the given element is present in the DOM.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeAttached(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeAttached(expectOptions);
}
/**
 * Asserts that the given element is present in the DOM and visible in the viewport of the page.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeInViewport(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeInViewport(expectOptions);
}
/**
 * Asserts that the given element is not present in the DOM or not visible in the viewport of the page.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementNotToBeInViewport(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).not.toBeInViewport(expectOptions);
}
/**
 * Asserts that the given element is checked.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeChecked(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeChecked(expectOptions);
}
/**
 * Asserts that the given element is not checked.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementNotToBeChecked(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).not.toBeChecked(expectOptions);
}
/**
 * Asserts that the given element is disabled.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeDisabled(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeDisabled(expectOptions);
}
/**
 * Asserts that the given element is enabled.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeEnabled(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeEnabled(expectOptions);
}
/**
 * Asserts that the given element is editable.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToBeEditable(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeEditable(expectOptions);
}
/**
 * Asserts that the element equals the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveText(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveText(text, expectOptions);
}
/**
 * Asserts that the element does not equal the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
async function expectElementNotToHaveText(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).not.toHaveText(text, expectOptions);
}
/**
 * Asserts that the element contains the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
async function expectElementToContainText(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toContainText(text, expectOptions);
}
/**
 * Asserts that the element does not contain the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
async function expectElementNotToContainText(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).not.toContainText(text, expectOptions);
}
/**
 * Asserts that the given element points to an input text box with the given text or Regex.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {string | RegExp} text - The string or regular expression to match against the element's value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveValue(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveValue(text, expectOptions);
}
/**
 * Asserts that the given element points to a multi-select/combobox (i.e. a select with the multiple attribute) and the specified values are selected.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {Array<string | RegExp>} text - The array of strings or regular expressions to match against the element's values.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveValues(input, text, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveValues(text, expectOptions);
}
/**
 * Asserts that the given element points to an empty editable element or to a DOM node that has no text.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementValueToBeEmpty(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toBeEmpty(expectOptions);
}
/**
 * Asserts that the given element points to a non-empty editable element or to a DOM node that has text.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementValueNotToBeEmpty(input, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).not.toBeEmpty(expectOptions);
}
/**
 * Asserts that an element has an attribute with the given value.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} attribute - The attribute to check for.
 * @param {string | RegExp} value - The value to match against the attribute.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveAttribute(input, attribute, value, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveAttribute(attribute, value, expectOptions);
}
/**
 * Asserts that an element has an attribute which contains the given value.
 * A string is used as a regular-expression source (partial match); pass a RegExp for full control.
 * For a literal value that may contain regex metacharacters, wrap it with the exported `escapeRegExp`.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} attribute - The attribute to check for.
 * @param {string | RegExp} value - The regex source string or RegExp to match against the attribute.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToContainAttribute(input, attribute, value, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    const pattern = typeof value === 'string' ? buildRegExpFromSource(value, 'expectElementToContainAttribute') : value;
    await assert(locator, message).toHaveAttribute(attribute, pattern, expectOptions);
}
/**
 * Asserts that the given element has the specified count.
 * @param {string | Locator} input - Either a string (selector) or a Locator object to get the element count.
 * @param {number} count - The count to match against the element's count.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveCount(input, count, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveCount(count, expectOptions);
}
/**
 * Asserts that the given element's `class` attribute matches the expected value.
 * Note: a string `expected` must match the ENTIRE class attribute exactly (not a substring). Pass a
 * RegExp, or an array of strings/RegExps (one per class), to match individual classes.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string | RegExp | Array<string | RegExp>} expected - The expected class value(s).
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveClass(input, expected, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveClass(expected, expectOptions);
}
/**
 * Asserts that the given element has the specified computed CSS property value.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} name - The CSS property name (e.g. 'display', 'color').
 * @param {string | RegExp} value - The expected computed value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveCSS(input, name, value, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveCSS(name, value, expectOptions);
}
/**
 * Asserts that the given element has the specified `id` attribute.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string | RegExp} id - The expected id value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectElementToHaveId(input, id, options) {
    const { assert, expectOptions, locator, message } = getLocatorAndAssert(input, options);
    await assert(locator, message).toHaveId(id, expectOptions);
}
/**
 * 2. Page Assertions: This section contains functions that perform assertions on the entire page.
 * These functions check for conditions such as URL, title, etc.
 */
/**
 * Asserts that the current page URL equals the provided string or matches the provided regular expression.
 * @param {string | RegExp} urlOrRegExp - The string URL to match exactly, or the regular expression pattern the current page URL must match.
 */
async function expectPageToHaveURL(urlOrRegExp, options) {
    const assert = getExpectWithSoftOption(options);
    await assert((0, page_utils_1.getPage)(), (0, option_utils_1.getPlaywrightExpectMessage)(options)).toHaveURL(urlOrRegExp, (0, option_utils_1.getPlaywrightExpectOptions)(options));
}
/**
 * Asserts that the current page URL contains the provided string or regular expression — as the name says, a partial match.
 * A literal string with regex metacharacters should be wrapped with the exported `escapeRegExp` first.
 * @param {string | RegExp} urlOrRegExp - The string or regular expression the current page URL must contain.
 */
async function expectPageToContainURL(urlOrRegExp, options) {
    const assert = getExpectWithSoftOption(options);
    await assert((0, page_utils_1.getPage)(), (0, option_utils_1.getPlaywrightExpectMessage)(options)).toHaveURL(typeof urlOrRegExp === 'string' ? buildRegExpFromSource(urlOrRegExp, 'expectPageToContainURL') : urlOrRegExp, (0, option_utils_1.getPlaywrightExpectOptions)(options));
}
/**
 * This method will be used for future stories validations Asserts that the current page Title
 * matches exactly the provided title or regular expression.
 * @param {string | RegExp} titleOrRegExp - The title or regular expression to match against the current page title.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
async function expectPageToHaveTitle(titleOrRegExp, options) {
    const assert = getExpectWithSoftOption(options);
    await assert((0, page_utils_1.getPage)(), (0, option_utils_1.getPlaywrightExpectMessage)(options)).toHaveTitle(titleOrRegExp, (0, option_utils_1.getPlaywrightExpectOptions)(options));
}
/**
 * Asserts that the number of pages in the current context is equal to the specified size.
 *
 * @param {number} numberOfPages - The expected number of pages.
 * @param {SoftOption} [options] - Optional settings for the Soft assertion.
 * @returns {void}
 */
function expectPageSizeToBeEqualTo(numberOfPages, options) {
    const assert = getExpectWithSoftOption(options);
    assert((0, page_utils_1.getAllPages)().length).toEqual(numberOfPages);
}
/**
 * Asserts that the text from an alert equals the provided string.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from which to trigger the alert and retrieve its text.
 * @param {string} text - The string to match against the alert's text.
 * @param {ExpectOptions & TimeoutOption} [options] - Optional. The options to configure the expectation, including timeout settings.
 */
async function expectAlertToHaveText(input, text, options) {
    const { assert, locator, message } = getLocatorAndAssert(input, options);
    assert(await (0, action_utils_1.getAlertText)(locator, options), message).toBe(text);
}
/**
 * Asserts that the text from an alert matches the provided string or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from which to trigger the alert and retrieve its text.
 * @param {string | RegExp} text - The string or RegExp to test against the alert's text. If a string is provided, the alert text should contain the expected text. If a RegExp is provided, the text must match the pattern.
 * @param {ExpectOptions & TimeoutOption} [options] - Optional. The options to configure the expectation, including timeout settings.
 */
async function expectAlertToMatchText(input, text, options) {
    const { assert, locator, message } = getLocatorAndAssert(input, options);
    assert(await (0, action_utils_1.getAlertText)(locator, options), message).toMatch(text);
}
//# sourceMappingURL=assert-utils.js.map