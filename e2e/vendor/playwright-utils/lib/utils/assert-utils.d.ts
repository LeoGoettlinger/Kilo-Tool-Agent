/**
 * AssertUtils.ts: This module contains utility functions for assertions in tests.
 * All expect assertions will dynamically wait until either the expect timeout specified in the
 * playwright.config is reached or the condition becomes true.
 * @module AssertUtils
 */
import { Locator, TestInfo } from '@playwright/test';
import { ExpectOptions, ExpectTextOptions, SoftOption, TimeoutOption } from '../types/optional-parameter-types';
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
export declare function escapeRegExp(value: string): string;
/**
 * Use this function to assert all the soft assertions.
 * @param {TestInfo} testInfo - The TestInfo object containing the test's information.
 */
export declare function assertAllSoftAssertions(testInfo: TestInfo): void;
/**
 * 1. Locator Assertions: This section contains functions that perform assertions on specific locators.
 * These functions check for various conditions such as visibility, presence in the DOM, text content, etc.
 */
/**
 * Asserts that the given element is not present in the DOM or is Hidden.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeHidden(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is present in the DOM and visible.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeVisible(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is present in the DOM.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeAttached(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is present in the DOM and visible in the viewport of the page.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeInViewport(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is not present in the DOM or not visible in the viewport of the page.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementNotToBeInViewport(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is checked.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeChecked(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is not checked.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementNotToBeChecked(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is disabled.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeDisabled(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is enabled.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeEnabled(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element is editable.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToBeEditable(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the element equals the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveText(input: string | Locator, text: string | RegExp | Array<string | RegExp>, options?: ExpectOptions & ExpectTextOptions): Promise<void>;
/**
 * Asserts that the element does not equal the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
export declare function expectElementNotToHaveText(input: string | Locator, text: string | RegExp | Array<string | RegExp>, options?: ExpectOptions & ExpectTextOptions): Promise<void>;
/**
 * Asserts that the element contains the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToContainText(input: string | Locator, text: string | RegExp | Array<string | RegExp>, options?: ExpectOptions & ExpectTextOptions): Promise<void>;
/**
 * Asserts that the element does not contain the provided string or string array or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the text to assert.
 * @param {string | string[] | RegExp} text - The string, string array or regular expression to match against the element's text.
 * @param {ExpectOptions & ExpectTextOptions} options - The options to pass to the expect function.
 */
export declare function expectElementNotToContainText(input: string | Locator, text: string | RegExp | Array<string | RegExp>, options?: ExpectOptions & ExpectTextOptions): Promise<void>;
/**
 * Asserts that the given element points to an input text box with the given text or Regex.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {string | RegExp} text - The string or regular expression to match against the element's value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveValue(input: string | Locator, text: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element points to a multi-select/combobox (i.e. a select with the multiple attribute) and the specified values are selected.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {Array<string | RegExp>} text - The array of strings or regular expressions to match against the element's values.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveValues(input: string | Locator, text: Array<string | RegExp>, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element points to an empty editable element or to a DOM node that has no text.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementValueToBeEmpty(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element points to a non-empty editable element or to a DOM node that has text.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from where we retrieve the input value to assert.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementValueNotToBeEmpty(input: string | Locator, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that an element has an attribute with the given value.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} attribute - The attribute to check for.
 * @param {string | RegExp} value - The value to match against the attribute.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveAttribute(input: string | Locator, attribute: string, value: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that an element has an attribute which contains the given value.
 * A string is used as a regular-expression source (partial match); pass a RegExp for full control.
 * For a literal value that may contain regex metacharacters, wrap it with the exported `escapeRegExp`.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} attribute - The attribute to check for.
 * @param {string | RegExp} value - The regex source string or RegExp to match against the attribute.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToContainAttribute(input: string | Locator, attribute: string, value: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element has the specified count.
 * @param {string | Locator} input - Either a string (selector) or a Locator object to get the element count.
 * @param {number} count - The count to match against the element's count.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveCount(input: string | Locator, count: number, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element's `class` attribute matches the expected value.
 * Note: a string `expected` must match the ENTIRE class attribute exactly (not a substring). Pass a
 * RegExp, or an array of strings/RegExps (one per class), to match individual classes.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string | RegExp | Array<string | RegExp>} expected - The expected class value(s).
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveClass(input: string | Locator, expected: string | RegExp | Array<string | RegExp>, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element has the specified computed CSS property value.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string} name - The CSS property name (e.g. 'display', 'color').
 * @param {string | RegExp} value - The expected computed value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveCSS(input: string | Locator, name: string, value: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the given element has the specified `id` attribute.
 * @param {string | Locator} input - Either a string (selector) or a Locator object.
 * @param {string | RegExp} id - The expected id value.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectElementToHaveId(input: string | Locator, id: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * 2. Page Assertions: This section contains functions that perform assertions on the entire page.
 * These functions check for conditions such as URL, title, etc.
 */
/**
 * Asserts that the current page URL equals the provided string or matches the provided regular expression.
 * @param {string | RegExp} urlOrRegExp - The string URL to match exactly, or the regular expression pattern the current page URL must match.
 */
export declare function expectPageToHaveURL(urlOrRegExp: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the current page URL contains the provided string or regular expression — as the name says, a partial match.
 * A literal string with regex metacharacters should be wrapped with the exported `escapeRegExp` first.
 * @param {string | RegExp} urlOrRegExp - The string or regular expression the current page URL must contain.
 */
export declare function expectPageToContainURL(urlOrRegExp: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * This method will be used for future stories validations Asserts that the current page Title
 * matches exactly the provided title or regular expression.
 * @param {string | RegExp} titleOrRegExp - The title or regular expression to match against the current page title.
 * @param {ExpectOptions} options - The options to pass to the expect function.
 */
export declare function expectPageToHaveTitle(titleOrRegExp: string | RegExp, options?: ExpectOptions): Promise<void>;
/**
 * Asserts that the number of pages in the current context is equal to the specified size.
 *
 * @param {number} numberOfPages - The expected number of pages.
 * @param {SoftOption} [options] - Optional settings for the Soft assertion.
 * @returns {void}
 */
export declare function expectPageSizeToBeEqualTo(numberOfPages: number, options?: SoftOption): void;
/**
 * Asserts that the text from an alert equals the provided string.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from which to trigger the alert and retrieve its text.
 * @param {string} text - The string to match against the alert's text.
 * @param {ExpectOptions & TimeoutOption} [options] - Optional. The options to configure the expectation, including timeout settings.
 */
export declare function expectAlertToHaveText(input: string | Locator, text: string, options?: ExpectOptions & TimeoutOption): Promise<void>;
/**
 * Asserts that the text from an alert matches the provided string or regular expression.
 * @param {string | Locator} input - Either a string (selector) or a Locator object from which to trigger the alert and retrieve its text.
 * @param {string | RegExp} text - The string or RegExp to test against the alert's text. If a string is provided, the alert text should contain the expected text. If a RegExp is provided, the text must match the pattern.
 * @param {ExpectOptions & TimeoutOption} [options] - Optional. The options to configure the expectation, including timeout settings.
 */
export declare function expectAlertToMatchText(input: string | Locator, text: string | RegExp, options?: ExpectOptions & TimeoutOption): Promise<void>;
//# sourceMappingURL=assert-utils.d.ts.map