/**
 * action-utils.ts: This module provides a set of utility functions for performing various actions in Playwright tests.
 * These actions include navigation, interaction with page elements, handling of dialogs, and more.
 */
import { Locator } from '@playwright/test';
import { CheckOptions, ClearOptions, ClickOptions, DoubleClickOptions, DragOptions, FillOptions, HoverOptions, KeyboardPressOptions, PressSequentiallyOptions, SelectOptions, StabilityOption, TimeoutOption, UploadOptions, UploadValues, VisibilityOption } from '../types/optional-parameter-types';
/**
 * Clicks on a specified element.
 * @param {string | Locator} input - The element to click on.
 * @param {ClickOptions} options - The click options.
 */
export declare function click(input: string | Locator, options?: ClickOptions): Promise<void>;
/**
 * Clicks on a specified element and waits for navigation.
 * @param {string | Locator} input - The element to click on.
 * @param {ClickOptions} options - The click options.
 */
export declare function clickAndNavigate(input: string | Locator, options?: ClickOptions): Promise<void>;
/**
 * Fills a specified element with a value.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
export declare function fill(input: string | Locator, value: string, options?: FillOptions): Promise<void>;
/**
 * Fills a specified element with a value and press Enter.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
export declare function fillAndEnter(input: string | Locator, value: string, options?: FillOptions): Promise<void>;
/**
 * Fills a specified element with a value and press Tab.
 * @param {string | Locator} input - The element to fill.
 * @param {string} value - The value to fill the element with.
 * @param {FillOptions} options - The fill options.
 */
export declare function fillAndTab(input: string | Locator, value: string, options?: FillOptions): Promise<void>;
/**
 * Types a value into a specified element, simulating keystrokes character by character.
 * @param {string | Locator} input - The element into which the value will be typed. This can be either a string representing the selector or a Locator object.
 * @param {string} value - The string value to be typed into the element, character by character.
 * @param {PressSequentiallyOptions} [options] - Optional configuration for the typing action.
 */
export declare function pressSequentially(input: string | Locator, value: string, options?: PressSequentiallyOptions): Promise<void>;
/**
 * Simulates the action of pressing a key or a combination of keys on the page.
 * This function is useful for scenarios where you need to simulate key presses like 'Enter', 'Tab', etc on the page.
 * @param {string} key - The key or combination of keys to be pressed. For example, 'Enter', 'Tab', or 'Control+A'.
 * @param {KeyboardPressOptions} [options] - Optional configuration for the key press action, i.e. `delay` between key presses. There is no locator, so visibility/stability options do not apply here — use `pressLocatorKeyboard` for element-targeted key presses.
 */
export declare function pressPageKeyboard(key: string, options?: KeyboardPressOptions): Promise<void>;
/**
 * Simulates the action of pressing a key or a combination of keys on a specified element.
 * This function is useful for scenarios where you need to simulate key presses like 'Enter', 'Tab', etc on a specified element.
 * @param {string | Locator} input - The element on which the key press action will be performed. This can be either a string representing the selector or a Locator object.
 * @param {string} key - The key or combination of keys to be pressed. For example, 'Enter', 'Tab', or 'Control+A'.
 * @param {PressSequentiallyOptions} [options] - Optional configuration for the key press action. This can include options like delay between key presses.
 */
export declare function pressLocatorKeyboard(input: string | Locator, key: string, options?: PressSequentiallyOptions): Promise<void>;
/**
 * Clears the value of a specified element.
 * @param {string | Locator} input - The element to clear.
 * @param {ClearOptions} options - The clear options.
 */
export declare function clear(input: string | Locator, options?: ClearOptions): Promise<void>;
/**
 * Checks a specified checkbox or radio button.
 * @param {string | Locator} input - The checkbox or radio button to check.
 * @param {CheckOptions} options - The check options.
 */
export declare function check(input: string | Locator, options?: CheckOptions): Promise<void>;
/**
 * Unchecks a specified checkbox or radio button.
 * @param {string | Locator} input - The checkbox or radio button to uncheck.
 * @param {CheckOptions} options - The uncheck options.
 */
export declare function uncheck(input: string | Locator, options?: CheckOptions): Promise<void>;
/**
 * Selects an option in a dropdown by its value.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {string} value - The value of the option to select.
 * @param {SelectOptions} options - The select options.
 */
export declare function selectByValue(input: string | Locator, value: string, options?: SelectOptions): Promise<void>;
/**
 * Selects options in a dropdown by their values (multi select).
 * @param {string | Locator} input - The dropdown to select options in.
 * @param {Array<string>} value - The values of the options to select.
 * @param {SelectOptions} options - The select options.
 */
export declare function selectByValues(input: string | Locator, value: Array<string>, options?: SelectOptions): Promise<void>;
/**
 * Selects an option in a dropdown by its text.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {string} text - The text of the option to select.
 * @param {SelectOptions} options - The select options.
 */
export declare function selectByText(input: string | Locator, text: string, options?: SelectOptions): Promise<void>;
/**
 * Selects an option in a dropdown by its index.
 * @param {string | Locator} input - The dropdown to select an option in.
 * @param {number} index - The index of the option to select.
 * @param {SelectOptions} options - The select options.
 */
export declare function selectByIndex(input: string | Locator, index: number, options?: SelectOptions): Promise<void>;
/**
 * Accepts an alert dialog.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {string} [options.promptText] - The text to enter into a prompt dialog. Optional.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
export declare function acceptAlert(input: string | Locator, options?: {
    promptText?: string;
} & TimeoutOption): Promise<string>;
/**
 * Dismisses an alert dialog.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
export declare function dismissAlert(input: string | Locator, options?: TimeoutOption): Promise<string>;
/**
 * Gets the text of an alert dialog and dismisses the alert triggered.
 * @param {string | Locator} input - The element to click to trigger the alert.
 * @param {number} [options.timeout] - Maximum time to wait for the trigger click and alert in milliseconds. Optional.
 * @returns {Promise<string>} - The message of the dialog.
 */
export declare function getAlertText(input: string | Locator, options?: TimeoutOption): Promise<string>;
/**
 * Hovers over a specified element.
 * @param {string | Locator} input - The element to hover over.
 * @param {HoverOptions} options - The hover options.
 */
export declare function hover(input: string | Locator, options?: HoverOptions): Promise<void>;
/**
 * Focuses on a specified element.
 * @param {string | Locator} input - The element to focus on.
 * @param {TimeoutOption} options - The timeout options.
 */
export declare function focus(input: string | Locator, options?: TimeoutOption & VisibilityOption & StabilityOption): Promise<void>;
/**
 * Removes focus from a specified element.
 * @param {string | Locator} input - The element to blur.
 * @param {TimeoutOption} options - The timeout options.
 */
export declare function blur(input: string | Locator, options?: TimeoutOption & VisibilityOption & StabilityOption): Promise<void>;
/**
 * Drags and drops a specified element to a destination.
 * @param {string | Locator} input - The element to drag.
 * @param {string | Locator} dest - The destination to drop the element at.
 * @param {DragOptions} options - The drag options.
 */
export declare function dragAndDrop(input: string | Locator, dest: string | Locator, options?: DragOptions): Promise<void>;
/**
 * Double clicks on a specified element.
 * @param {string | Locator} input - The element to double click on.
 * @param {DoubleClickOptions} options - The double click options.
 */
export declare function doubleClick(input: string | Locator, options?: DoubleClickOptions): Promise<void>;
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
export declare function downloadFile(input: string | Locator, savePath: string, options?: ClickOptions): Promise<string>;
/**
 * Uploads files to a specified element.
 * @param {string | Locator} input - The element to upload files to.
 * @param {UploadValues} path - The files to upload.
 * @param {UploadOptions} options - The upload options.
 */
export declare function uploadFiles(input: string | Locator, path: UploadValues, options?: UploadOptions): Promise<void>;
/**
 * Scrolls a specified element into view.
 * @param {string | Locator} input - The element to scroll into view.
 * @param {TimeoutOption} options - The timeout options.
 */
export declare function scrollLocatorIntoView(input: string | Locator, options?: TimeoutOption): Promise<void>;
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
export declare function clickByJS(input: string | Locator, options?: TimeoutOption): Promise<void>;
/**
 * Clears the value of an input element and triggers an input event.
 * This method is particularly useful in tests where the standard clear or fill functions fail to clear the text.
 * The `input` event is dispatched with the `bubbles` option set to true,
 * allowing the event to bubble up through the DOM, which can trigger event
 * listeners attached to parent elements, ensuring the application reacts as expected.
 * @param {string | Locator} input - The element whose input value is to be cleared. Can be a string selector or a Playwright Locator.
 * @param {TimeoutOption} options - Optional timeout (ms). Defaults to `ACTION_TIMEOUT`; pass `{ timeout }` to override.
 */
export declare function clearByJS(input: string | Locator, options?: TimeoutOption): Promise<void>;
//# sourceMappingURL=action-utils.d.ts.map