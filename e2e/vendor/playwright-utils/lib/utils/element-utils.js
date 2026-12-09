"use strict";
/**
 * element-utils.ts: This module provides utility functions for retrieving text from web elements in web page and conditional statements with in Playwright.
 * These utilities include a variety of functions for retrieving text, input values, URLs, and checking conditions such as
 * whether an element is visible or checked. It provides a layer of abstraction over Playwright's built-in methods for
 * interacting with elements, making it easier to perform common tasks and checks on web elements.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getText = getText;
exports.getAllTexts = getAllTexts;
exports.getInputValue = getInputValue;
exports.getAllInputValues = getAllInputValues;
exports.getAttribute = getAttribute;
exports.getLocatorCount = getLocatorCount;
exports.isElementAttached = isElementAttached;
exports.isElementVisible = isElementVisible;
exports.isElementHidden = isElementHidden;
exports.isElementChecked = isElementChecked;
exports.isElementEnabled = isElementEnabled;
exports.isElementDisabled = isElementDisabled;
exports.waitForElementToBeStable = waitForElementToBeStable;
exports.waitForElementToBeVisible = waitForElementToBeVisible;
exports.waitForElementToBeHidden = waitForElementToBeHidden;
exports.waitForElementToBeAttached = waitForElementToBeAttached;
exports.waitForFirstElementToBeAttached = waitForFirstElementToBeAttached;
exports.waitForElementToBeDetached = waitForElementToBeDetached;
const locator_utils_1 = require("./locator-utils");
const timeouts_1 = require("../constants/timeouts");
const page_utils_1 = require("./page-utils");
const setup_1 = require("../setup");
const test_1 = require("@playwright/test");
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
async function getText(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    return (await locator.innerText(options)).trim();
}
/**
 * Returns the inner text of all Locator objects.
 * @param {string | Locator} input - The input to create the Locator from.
 * @returns {Promise<Array<string>>} - The inner text of all Locator objects.
 */
async function getAllTexts(input, options) {
    await waitForFirstElementToBeAttached(input, options);
    const locator = (0, locator_utils_1.getLocator)(input);
    return (await locator.allInnerTexts()).map(text => text.trim());
}
/**
 * Returns the input value of a Locator object.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<string>} - The input value of the Locator.
 */
async function getInputValue(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    return (await locator.inputValue(options)).trim();
}
/**
 * Returns the input values of all Locator objects.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {LocatorWaitOptions} [options] - Optional wait/timeout options.
 * @returns {Promise<Array<string>>} - The input values of all Locator objects.
 */
async function getAllInputValues(input, options) {
    const locators = await (0, locator_utils_1.getAllLocators)(input, options);
    const inputValueOptions = options?.timeout === undefined ? undefined : { timeout: options.timeout };
    return Promise.all(locators.map(locator => getInputValue(locator, inputValueOptions)));
}
/**
 * Returns the attribute of a Locator object.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {string} attributeName - The name of the attribute to get.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<null | string>} - The attribute of the Locator if present or null if absent.
 */
async function getAttribute(input, attributeName, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    return (await locator.getAttribute(attributeName, options))?.trim() ?? null;
}
/**
 * Returns the count of Locator objects.
 * Does not wait by default, so a legitimate count of 0 returns immediately instead of blocking
 * for the full timeout. Pass `{ waitForLocator: true }` to wait for the first element to attach
 * before counting. Real errors (e.g. an invalid selector) propagate rather than being masked as 0.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {LocatorWaitOptions} [options] - Optional wait/timeout options.
 * @returns {Promise<number>} - The count of the Locator objects.
 */
async function getLocatorCount(input, options) {
    if (options?.waitForLocator) {
        await waitForFirstElementToBeAttached(input, options);
    }
    return (0, locator_utils_1.getLocator)(input).count();
}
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
async function isElementAttached(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input); // Assuming getLocator returns a Playwright Locator
    const timeoutInMs = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
    try {
        await locator.waitFor({ state: 'attached', timeout: timeoutInMs });
        return true;
    }
    catch (error) {
        setup_1.logger.error(`isElementAttached- ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
}
/**
 * Checks if a Locator object is attached to DOM and is visible.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is visible, false otherwise.
 */
async function isElementVisible(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    const timeoutInMs = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
    const startTime = Date.now();
    try {
        while (Date.now() - startTime < timeoutInMs) {
            if (await locator.isVisible(options)) {
                return true;
            }
            // eslint-disable-next-line no-restricted-syntax
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    catch (error) {
        setup_1.logger.error(`isElementVisible- ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
}
/**
 * Checks if a Locator object is hidden or not present in DOM.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is hidden, false otherwise.
 */
async function isElementHidden(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    const timeoutInMs = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
    const startTime = Date.now();
    try {
        while (Date.now() - startTime < timeoutInMs) {
            if (await locator.isHidden(options)) {
                return true;
            }
            // eslint-disable-next-line no-restricted-syntax
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    catch (error) {
        setup_1.logger.error(`isElementHidden- ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
}
/**
 * Checks if a Locator object is checked.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is checked, false otherwise.
 */
async function isElementChecked(input, options) {
    try {
        if (await isElementVisible(input, options)) {
            return await (0, locator_utils_1.getLocator)(input).isChecked(options);
        }
    }
    catch (error) {
        setup_1.logger.error(`isElementChecked- ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
}
/**
 * Checks if a Locator object is enabled.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is enabled, false otherwise.
 */
async function isElementEnabled(input, options) {
    try {
        return await (0, locator_utils_1.getLocator)(input).isEnabled(options);
    }
    catch (error) {
        setup_1.logger.error(`isElementEnabled- ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
}
/**
 * Checks if a Locator object is disabled.
 * @param {string | Locator} input - The input to create the Locator from.
 * @param {TimeoutOption} [options] - Optional timeout options.
 * @returns {Promise<boolean>} - True if the Locator is disabled, false otherwise.
 */
async function isElementDisabled(input, options) {
    try {
        return await (0, locator_utils_1.getLocator)(input).isDisabled(options);
    }
    catch (error) {
        setup_1.logger.error(`isElementDisabled- ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
}
/* eslint-disable playwright/no-conditional-in-test */
/**
 * Waits for an element to be stable on the page.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves to a boolean indicating if the element is stable.
 */
async function waitForElementToBeStable(input, options) {
    let result = false;
    // eslint-disable-next-line complexity
    await test_1.test.step('waitForElementToBeStable', async () => {
        const locator = (0, locator_utils_1.getLocator)(input);
        const maxWaitTime = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
        let stableCounter = 0;
        const initialBoundingBox = await locator.boundingBox();
        let lastX = initialBoundingBox?.x ?? null;
        let lastY = initialBoundingBox?.y ?? null;
        const startTime = Date.now();
        await (0, page_utils_1.wait)(200);
        while (Date.now() - startTime < maxWaitTime) {
            const { x, y } = (await locator.boundingBox()) ?? { x: null, y: null };
            if (x === lastX && y === lastY) {
                stableCounter++;
                if (stableCounter >= 3) {
                    result = true;
                    break;
                }
                await (0, page_utils_1.wait)(100);
            }
            else {
                // stableCounter = 0;
                await (0, page_utils_1.wait)(200);
            }
            lastX = x;
            lastY = y;
        }
        if (!result) {
            setup_1.logger.error('Max wait time exceeded. Element is not stable.');
        }
    });
    return result;
}
/**
 * Waits for an element to be visible on the page.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is visible.
 */
async function waitForElementToBeVisible(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.waitFor({ state: 'visible', timeout: options?.timeout ?? timeouts_1.SMALL_TIMEOUT });
}
/**
 * Waits for an element to be hidden on the page or detached from the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is hidden.
 */
async function waitForElementToBeHidden(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.waitFor({ state: 'hidden', timeout: options?.timeout ?? timeouts_1.SMALL_TIMEOUT });
}
/**
 * Waits for an element to be attached to the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is attached to the DOM.
 */
async function waitForElementToBeAttached(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.waitFor({ state: 'attached', timeout: options?.timeout ?? timeouts_1.SMALL_TIMEOUT });
}
/**
 * Ensures that the first element of the locator is attached to the DOM if the waitForLocator option is true.
 * @param {string | Locator} input - The input to create the Locator from. It can be a string or a Locator.
 * @param {LocatorWaitOptions} [options] - Optional parameters for Locator waiting options.
 * @returns {Promise<void>} - A promise that resolves when the element is attached or immediately if waitForLocator is false.
 */
async function waitForFirstElementToBeAttached(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    const waitForLocator = options?.waitForLocator ?? true;
    // If waitForLocator is true, wait for the element to be attached before returning the locators
    if (waitForLocator) {
        await waitForElementToBeAttached(locator.first(), options);
    }
}
/**
 * Waits for an element to be detached from the DOM.
 * @param input - The element or locator to wait for.
 * @param options - Optional timeout options.
 * @returns A promise that resolves when the element is detached from the DOM.
 */
async function waitForElementToBeDetached(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.waitFor({ state: 'detached', timeout: options?.timeout ?? timeouts_1.SMALL_TIMEOUT });
}
//# sourceMappingURL=element-utils.js.map