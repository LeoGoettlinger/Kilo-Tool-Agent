"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.click = click;
exports.clickAndNavigate = clickAndNavigate;
exports.fill = fill;
exports.fillAndEnter = fillAndEnter;
exports.fillAndTab = fillAndTab;
exports.pressSequentially = pressSequentially;
exports.pressPageKeyboard = pressPageKeyboard;
exports.pressLocatorKeyboard = pressLocatorKeyboard;
exports.clear = clear;
exports.check = check;
exports.uncheck = uncheck;
exports.selectByValue = selectByValue;
exports.selectByValues = selectByValues;
exports.selectByText = selectByText;
exports.selectByIndex = selectByIndex;
exports.acceptAlert = acceptAlert;
exports.dismissAlert = dismissAlert;
exports.getAlertText = getAlertText;
exports.hover = hover;
exports.focus = focus;
exports.blur = blur;
exports.dragAndDrop = dragAndDrop;
exports.doubleClick = doubleClick;
exports.downloadFile = downloadFile;
exports.uploadFiles = uploadFiles;
exports.scrollLocatorIntoView = scrollLocatorIntoView;
exports.clickByJS = clickByJS;
exports.clearByJS = clearByJS;
const tslib_1 = require("tslib");
/**
 * action-utils.ts: This module provides a set of utility functions for performing various actions in Playwright tests.
 * These actions include navigation, interaction with page elements, handling of dialogs, and more.
 */
const test_1 = tslib_1.__importDefault(require("@playwright/test"));
const page_utils_1 = require("./page-utils");
const timeouts_1 = require("../constants/timeouts");
const locator_utils_1 = require("./locator-utils");
const loadstate_1 = require("../constants/loadstate");
const option_utils_1 = require("./option-utils");
const element_utils_1 = require("./element-utils");
/**
 * 1. Actions: This section contains functions for interacting with elements on a web page.
 * These functions include clicking, filling input fields, typing, clearing input fields, checking and unchecking checkboxes, selecting options in dropdowns, and more.
 */
/**
 * Returns a locator, ensuring visibility by default, with the option to override visibility and stability checks.
 * Intended for internal use, this function facilitates retrieving locators under specific conditions—
 * visibility (enabled by default) and stability (optional), as per the requirements for further actions.
 * Users have the flexibility to adjust these checks via the `options` parameter.
 *
 * @param input - The selector string or Locator object used to find the element. This serves as the base for locating the element.
 * @param options - Optional. Configuration for locator retrieval. Allows overriding the default behavior for visibility and enables stability checks.
 * Use `{ onlyVisible: false }` to include non-visible elements and `{ stable: true }` to wait for the element to stabilize.
 * @returns A Promise that resolves to a Locator. This locator has been checked for visibility (enabled by default) and,
 * if specified in `options`, for stability, ensuring it meets the specified conditions.
 */
async function getLocatorWithStableAndVisibleOptions(input, options) {
    const locator = (0, locator_utils_1.getVisibleLocator)(input, options);
    if (options?.stable) {
        await (0, element_utils_1.waitForElementToBeStable)(input, options);
    }
    return locator;
}
/**
 * Clicks on a specified element.
 * @param {string | Locator} input - The element to click on.
 * @param {ClickOptions} options - The click options.
 */
async function click(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.click((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Clicks on a specified element and waits for navigation.
 * @param {string | Locator} input - The element to click on.
 * @param {ClickOptions} options - The click options.
 */
async function clickAndNavigate(input, options) {
    const timeout = options?.timeout ?? timeouts_1.STANDARD_TIMEOUT;
    const elementHandle = await (0, locator_utils_1.getLocator)(input).elementHandle((0, option_utils_1.getPlaywrightTimeoutOptions)(options));
    try {
        // Adding 100 ms to the framenavigated timeout prioritizes locator error during click over navigation error, aiding in accurate debugging.
        await Promise.all([click(input, options), (0, page_utils_1.getPage)().waitForEvent('framenavigated', { timeout: timeout + 100 })]);
        await (0, page_utils_1.getPage)().waitForLoadState(options?.loadState ?? (0, loadstate_1.getDefaultLoadState)(), {
            timeout,
        });
        // Wait for the element to be hidden or stale after navigation. If stale then catch the error and return.
        await test_1.default.step('Wait for element to be stale/hidden after navigation and ignore any errors in this step', async () => {
            await elementHandle?.waitForElementState('hidden', { timeout });
        }, { box: true });
    }
    catch (error) {
        if (error instanceof Error && error.name === 'TimeoutError' && error.message.includes('framenavigated')) {
            throw new Error(`After the click action, the page did not navigate to a new page\n ${error.message}`);
        }
        else if (error instanceof Error && !error.message.includes('elementHandle.waitForElementState')) {
            throw error;
        }
    }
}
/**
 * Fills a specified element with a value.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
async function fill(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.fill(value, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Fills a specified element with a value and press Enter.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
async function fillAndEnter(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.fill(value, (0, option_utils_1.getPlaywrightActionOptions)(options));
    await locator.press('Enter');
}
/**
 * Fills a specified element with a value and press Tab.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
async function fillAndTab(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.fill(value, (0, option_utils_1.getPlaywrightActionOptions)(options));
    await locator.press('Tab');
}
/**
 * Types a value into a specified element, simulating keystrokes character by character.
 * @param {string | Locator} input - The element into which the value will be typed. This can be either a string representing the selector or a Locator object.
 * @param {string} value - The string value to be typed into the element, character by character.
 * @param {PressSequentiallyOptions} [options] - Optional configuration for the typing action.
 */
async function pressSequentially(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.pressSequentially(value, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Simulates the action of pressing a key or a combination of keys on the page.
 * This function is useful for scenarios where you need to simulate key presses like 'Enter', 'Tab', etc on the page.
 * @param {string} key - The key or combination of keys to be pressed. For example, 'Enter', 'Tab', or 'Control+A'.
 * @param {KeyboardPressOptions} [options] - Optional configuration for the key press action, i.e. `delay` between key presses. There is no locator, so visibility/stability options do not apply here — use `pressLocatorKeyboard` for element-targeted key presses.
 */
async function pressPageKeyboard(key, options) {
    await (0, page_utils_1.getPage)().keyboard.press(key, (0, option_utils_1.getPlaywrightKeyboardPressOptions)(options));
}
/**
 * Simulates the action of pressing a key or a combination of keys on a specified element.
 * This function is useful for scenarios where you need to simulate key presses like 'Enter', 'Tab', etc on a specified element.
 * @param {string | Locator} input - The element on which the key press action will be performed. This can be either a string representing the selector or a Locator object.
 * @param {string} key - The key or combination of keys to be pressed. For example, 'Enter', 'Tab', or 'Control+A'.
 * @param {PressSequentiallyOptions} [options] - Optional configuration for the key press action. This can include options like delay between key presses.
 */
async function pressLocatorKeyboard(input, key, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.press(key, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Clears the value of a specified element.
 * @param {string | Locator} input - The element to clear.
 * @param {ClearOptions} options - The clear options.
 */
async function clear(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.clear((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Checks a specified checkbox or radio button.
 * @param {string | Locator} input - The checkbox or radio button to check.
 * @param {CheckOptions} options - The check options.
 */
async function check(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.check((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Unchecks a specified checkbox or radio button.
 * @param {string | Locator} input - The checkbox or radio button to uncheck.
 * @param {CheckOptions} options - The uncheck options.
 */
async function uncheck(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.uncheck((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Selects an option in a dropdown by its value.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {string} value - The value of the option to select.
 * @param {SelectOptions} options - The select options.
 */
async function selectByValue(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.selectOption({ value }, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Selects options in a dropdown by their values (multi select).
 * @param {string | Locator} input - The dropdown to select options in.
 * @param {Array<string>} value - The values of the options to select.
 * @param {SelectOptions} options - The select options.
 */
async function selectByValues(input, value, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.selectOption(value, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Selects an option in a dropdown by its text.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {string} text - The text of the option to select.
 * @param {SelectOptions} options - The select options.
 */
async function selectByText(input, text, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.selectOption({ label: text }, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Selects an option in a dropdown by its index.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {number} index - The index of the option to select.
 * @param {SelectOptions} options - The select options.
 */
async function selectByIndex(input, index, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.selectOption({ index }, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * 2. Alerts: This section contains functions for handling alert dialogs.
 * These functions include accepting and dismissing alerts, and getting the text of an alert.
 * All three share the private `handleDialog` helper below.
 */
/**
 * Clicks the trigger, waits for a dialog, records its message, and runs the given action
 * (accept/dismiss) on it. Shared implementation for the alert helpers.
 * Only a genuine wait-timeout is reported as "No dialog appeared"; any other error
 * (e.g. the trigger click failing) is rethrown unchanged instead of being masked.
 * @param {string | Locator} input - The element to click to trigger the dialog.
 * @param {(dialog: Dialog) => Promise<void>} action - What to do with the dialog once it appears.
 * @param {TimeoutOption} [options] - Maximum time to wait for the trigger click and dialog, in milliseconds.
 * @returns {Promise<string>} - The message of the dialog.
 */
async function handleDialog(input, action, options) {
    const timeoutInMs = options?.timeout ?? timeouts_1.SMALL_TIMEOUT;
    const page = (0, page_utils_1.getPage)();
    const locator = (0, locator_utils_1.getLocator)(input);
    let dialogMessage = '';
    let cancelDialogWait = () => undefined;
    const dialogPromise = new Promise((resolve, reject) => {
        let timeoutId;
        let isSettled = false;
        function cleanup() {
            page.off('dialog', onDialog);
            if (timeoutId !== undefined) {
                clearTimeout(timeoutId);
            }
        }
        function settle(callback) {
            if (isSettled) {
                return;
            }
            isSettled = true;
            cleanup();
            callback();
        }
        function onDialog(dialog) {
            dialogMessage = dialog.message();
            settle(() => {
                void Promise.resolve()
                    .then(() => action(dialog))
                    .then(resolve, reject);
            });
        }
        cancelDialogWait = () => settle(() => resolve());
        page.on('dialog', onDialog);
        if (timeoutInMs > 0) {
            timeoutId = setTimeout(() => {
                settle(() => reject(new Error(`No dialog appeared after waiting for ${timeoutInMs} ms.`)));
            }, timeoutInMs);
        }
    });
    const dialogResult = dialogPromise.then(() => undefined, (error) => error);
    try {
        await locator.click({ timeout: timeoutInMs });
    }
    catch (clickError) {
        cancelDialogWait();
        // The dialog wait is already guarded above; do not await it here because that would mask the real trigger error.
        void dialogResult;
        throw clickError;
    }
    const dialogError = await dialogResult;
    if (dialogError) {
        throw dialogError;
    }
    return dialogMessage;
}
/**
 * Accepts an alert dialog.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {string} [options.promptText] - The text to enter into a prompt dialog. Optional.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
async function acceptAlert(input, options) {
    return handleDialog(input, dialog => dialog.accept(options?.promptText), options);
}
/**
 * Dismisses an alert dialog.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
async function dismissAlert(input, options) {
    return handleDialog(input, dialog => dialog.dismiss(), options);
}
/**
 * Gets the text of an alert dialog and dismisses the alert triggered.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
async function getAlertText(input, options) {
    return handleDialog(input, dialog => dialog.dismiss(), options);
}
/**
 * Hovers over a specified element.
 * @param {string | Locator} input - The element to hover over.
 * @param {HoverOptions} options - The hover options.
 */
async function hover(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.hover((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Focuses on a specified element.
 * @param {string | Locator} input - The element to focus on.
 * @param {TimeoutOption} options - The timeout options.
 */
async function focus(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.focus((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Removes focus from a specified element.
 * @param {string | Locator} input - The element to blur.
 * @param {TimeoutOption} options - The timeout options.
 */
async function blur(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.blur((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Drags and drops a specified element to a destination.
 * @param {string | Locator} input - The element to drag.
 * @param {string | Locator} dest - The destination to drop the element at.
 * @param {DragOptions} options - The drag options.
 */
async function dragAndDrop(input, dest, options) {
    const drag = await getLocatorWithStableAndVisibleOptions(input, options);
    const drop = await getLocatorWithStableAndVisibleOptions(dest, options);
    await drag.dragTo(drop, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Double clicks on a specified element.
 * @param {string | Locator} input - The element to double click on.
 * @param {DoubleClickOptions} options - The double click options.
 */
async function doubleClick(input, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.dblclick((0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Triggers a file download by clicking the given element and saves the file to `savePath`.
 * Uses `saveAs()` only (no `download.path()`), so it works locally and when connecting to a remote browser (e.g. Docker or cloud).
 *
 * @param {string | Locator} input - Selector or locator for the element that starts the download (e.g. download button).
 * @param {string} savePath - Full path where the file should be saved along with file extension
 * @returns {Promise<string>} The suggested filename from the response, or the last segment of `savePath` if empty. Use for assertions or logging.
 * @throws If the element is not found, the click fails, the download fails, or save fails.
 * @example
 * const filename = await downloadFile('#download-btn', '/tmp/report.pdf');
 * expect(filename, 'Downloaded filename should match the expected report name').toBe('report.pdf');
 *
 * const filename = await downloadFile(myLocator, path.join(downloadDir, 'file.zip'), { timeout: 30000 });
 */
async function downloadFile(input, savePath, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    // Bound the wait so a click that never triggers a download fails fast instead of hanging
    // until the test timeout. Override via `options.timeout` for slow/large downloads.
    const downloadPromise = (0, page_utils_1.getPage)().waitForEvent('download', { timeout: options?.timeout ?? timeouts_1.STANDARD_TIMEOUT });
    // Prevent a timed download wait from becoming an unhandled rejection if the click fails first.
    void downloadPromise.catch(() => undefined);
    await click(locator, options);
    const download = await downloadPromise;
    const failure = await download.failure();
    if (failure) {
        throw new Error(`Download failed: ${failure}`);
    }
    await download.saveAs(savePath);
    const suggestedFilename = download.suggestedFilename();
    const savedFilename = savePath.split(/[\\/]/).filter(Boolean).pop() ?? savePath;
    return suggestedFilename || savedFilename;
}
/**
 * Uploads files to a specified element.
 * @param {string | Locator} input - The element to upload files to.
 * @param {UploadValues} path - The files to upload.
 * @param {UploadOptions} options - The upload options.
 */
async function uploadFiles(input, path, options) {
    const locator = await getLocatorWithStableAndVisibleOptions(input, options);
    await locator.setInputFiles(path, (0, option_utils_1.getPlaywrightActionOptions)(options));
}
/**
 * Scrolls a specified element into view.
 * @param {string | Locator} input - The element to scroll into view.
 * @param {TimeoutOption} options - The timeout options.
 */
async function scrollLocatorIntoView(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.scrollIntoViewIfNeeded(options);
}
/**
 * 3. JS: This section contains functions that use JavaScript to interact with elements on a web page.
 * These functions include clicking on an element using JavaScript.
 */
/**
 * Clicks on a specified element using JavaScript execution.
 * This method is particularly useful in tests where the standard Playwright `click` function fails to trigger the click event properly.
 * It directly invokes the `click` method on the HTMLElement, bypassing any potential issues with CSS, visibility, or DOM events.
 * @param {string | Locator} input - The element to click on. Can be a string selector or a Playwright `Locator` object.
 * @param {TimeoutOption} options - Optional timeout (ms). Defaults to `ACTION_TIMEOUT`; pass `{ timeout }` to override.
 */
async function clickByJS(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.evaluate((el) => el.click(), undefined, {
        timeout: options?.timeout ?? timeouts_1.ACTION_TIMEOUT,
    });
}
/**
 * Clears the value of an input element and triggers an input event.
 * This method is particularly useful in tests where the standard clear or fill functions fail to clear the text.
 * The `input` event is dispatched with the `bubbles` option set to true,
 * allowing the event to bubble up through the DOM, which can trigger event
 * listeners attached to parent elements, ensuring the application reacts as expected.
 * @param {string | Locator} input - The element whose input value is to be cleared. Can be a string selector or a Playwright Locator.
 * @param {TimeoutOption} options - Optional timeout (ms). Defaults to `ACTION_TIMEOUT`; pass `{ timeout }` to override.
 */
async function clearByJS(input, options) {
    const locator = (0, locator_utils_1.getLocator)(input);
    await locator.evaluate(element => {
        element.value = '';
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
    }, undefined, { timeout: options?.timeout ?? timeouts_1.ACTION_TIMEOUT });
}
//# sourceMappingURL=action-utils.js.map