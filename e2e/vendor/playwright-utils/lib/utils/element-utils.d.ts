/**
 * element-utils.ts: This module provides utility functions for retrieving text from web elements in web page and conditional statements with in Playwright.
 * These utilities include a variety of functions for retrieving text, input values, URLs, and checking conditions such as
 * whether an element is visible or checked. It provides a layer of abstraction over Playwright's built-in methods for
 * interacting with elements, making it easier to perform common tasks and checks on web elements.
 */
import { Locator } from '@playwright/test';
import { LocatorWaitOptions, TimeoutOption } from '../types/optional-parameter-types';
/**
 * 1. Retreiving Data: Use these functions to retrieve text, values, and counts from web elements.
 * These functions can also be used in conditional statements to check the state of web elements.
 * These functions are not intended for use in assertions, unless the built-in Playwright assertions do not meet your criteria.
 */
/**
 * Returns the inner text of a Locator object.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<string>} - The inner text of the Locator.
 */
export declare function getText(input: string | Locator, options?: TimeoutOption): Promise<string>;
/**
 * Returns the inner text of all Locator objects.
 * @param {string | Locator} input - The input to create the Locator from.
 * @returns {Promise<Array<string>>} - The inner text of all Locator objects.
 */
export declare function getAllTexts(input: string | Locator, options?: LocatorWaitOptions): Promise<Array<string>>;
/**
 * Returns the input value of a Locator object.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<string>} - The input value of the Locator.
 */
export declare function getInputValue(input: string | Locator, options?: TimeoutOption): Promise<string>;
/**
 * Returns the input values of all Locator objects.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {LocatorWaitOptions} [options] - Optional wait/timeout options.
 * @returns {Promise<Array<string>>} - The input values of all Locator objects.
 */
export declare function getAllInputValues(input: string | Locator, options?: LocatorWaitOptions): Promise<Array<string>>;
/**
 * Returns the attribute of a Locator object.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {string} attributeName - The name of the attribute to get.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<null | string>} - The attribute of the Locator if present or null if absent.
 */
export declare function getAttribute(input: string | Locator, attributeName: string, options?: TimeoutOption): Promise<null | string>;
/**
 * Returns the count of Locator objects.
 * Does not wait by default, so a legitimate count of 0 returns immediately instead of blocking
 * for the full timeout. Pass `{ waitForLocator: true }` to wait for the first element to attach
 * before counting. Real errors (e.g. an invalid selector) propagate rather than being masked as 0.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {LocatorWaitOptions} [options] - Optional wait/timeout options.
 * @returns {Promise<number>} - The count of the Locator objects.
 */
export declare function getLocatorCount(input: string | Locator, options?: LocatorWaitOptions): Promise<number>;
/**
 * 2. Conditions: Use these checks within conditional statements.
 * They are not intended for use in assertions, unless the built-in Playwright assertions do not meet your criteria.
 */
/**
 * Checks if a Locator object is attached to DOM.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is attached, false otherwise.
 */
export declare function isElementAttached(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Checks if a Locator object is attached to DOM and is visible.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is visible, false otherwise.
 */
export declare function isElementVisible(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Checks if a Locator object is hidden or not present in DOM.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is hidden, false otherwise.
 */
export declare function isElementHidden(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Checks if a Locator object is checked.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is checked, false otherwise.
 */
export declare function isElementChecked(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Checks if a Locator object is enabled.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is enabled, false otherwise.
 */
export declare function isElementEnabled(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Checks if a Locator object is disabled.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is disabled, false otherwise.
 */
export declare function isElementDisabled(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Waits for an element to be stable on the page.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves to a boolean indicating if the element is stable.
 */
export declare function waitForElementToBeStable(input: string | Locator, options?: TimeoutOption): Promise<boolean>;
/**
 * Waits for an element to be visible on the page.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is visible.
 */
export declare function waitForElementToBeVisible(input: string | Locator, options?: TimeoutOption): Promise<void>;
/**
 * Waits for an element to be hidden on the page or detached from the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is hidden.
 */
export declare function waitForElementToBeHidden(input: string | Locator, options?: TimeoutOption): Promise<void>;
/**
 * Waits for an element to be attached to the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is attached to the DOM.
 */
export declare function waitForElementToBeAttached(input: string | Locator, options?: TimeoutOption): Promise<void>;
/**
 * Ensures that the first element of the locator is attached to the DOM if the waitForLocator option is true.
 * @param {string | Locator} input - The input to create the Locator from. It can be a string or a Locator.
 * @param {LocatorWaitOptions} [options] - Optional parameters for Locator waiting options.
 * @returns {Promise<void>} - A promise that resolves when the element is attached or immediately if waitForLocator is false.
 */
export declare function waitForFirstElementToBeAttached(input: string | Locator, options?: LocatorWaitOptions): Promise<void>;
/**
 * Waits for an element to be detached from the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is detached from the DOM.
 */
export declare function waitForElementToBeDetached(input: string | Locator, options?: TimeoutOption): Promise<void>;
//# sourceMappingURL=element-utils.d.ts.map