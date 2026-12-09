"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyVisibleFilter = applyVisibleFilter;
exports.getPlaywrightVisibleOptions = getPlaywrightVisibleOptions;
exports.getPlaywrightLocatorOptions = getPlaywrightLocatorOptions;
exports.getPlaywrightActionOptions = getPlaywrightActionOptions;
exports.getPlaywrightKeyboardPressOptions = getPlaywrightKeyboardPressOptions;
exports.getPlaywrightTimeoutOptions = getPlaywrightTimeoutOptions;
exports.getPlaywrightExpectMessage = getPlaywrightExpectMessage;
exports.getPlaywrightExpectOptions = getPlaywrightExpectOptions;
function undefinedIfEmpty(options) {
    return Object.keys(options).length === 0 ? undefined : options;
}
function applyVisibleFilter(locator, options) {
    return options?.onlyVisible ? locator.locator('visible=true') : locator;
}
function getPlaywrightVisibleOptions(options) {
    if (!options) {
        return undefined;
    }
    const { onlyVisible: _onlyVisible, ...playwrightOptions } = options;
    return undefinedIfEmpty(playwrightOptions);
}
function getPlaywrightLocatorOptions(options) {
    if (!options) {
        return undefined;
    }
    const { onlyVisible: _onlyVisible, waitForLocator: _waitForLocator, timeout: _timeout, ...locatorOptions } = options;
    return undefinedIfEmpty(locatorOptions);
}
function getPlaywrightActionOptions(options) {
    if (!options) {
        return undefined;
    }
    const { loadState: _loadState, onlyVisible: _onlyVisible, stable: _stable, ...playwrightOptions } = options;
    return undefinedIfEmpty(playwrightOptions);
}
function getPlaywrightKeyboardPressOptions(options) {
    if (options?.delay === undefined) {
        return undefined;
    }
    return { delay: options.delay };
}
function getPlaywrightTimeoutOptions(options) {
    if (options?.timeout === undefined) {
        return undefined;
    }
    return { timeout: options.timeout };
}
function getPlaywrightExpectMessage(options) {
    if (!options) {
        return undefined;
    }
    if (typeof options === 'string') {
        return options;
    }
    if (options.message === undefined) {
        return undefined;
    }
    return { message: options.message };
}
function getPlaywrightExpectOptions(options) {
    if (!options || typeof options === 'string') {
        return undefined;
    }
    const { message: _message, soft: _soft, ...expectOptions } = options;
    return undefinedIfEmpty(expectOptions);
}
//# sourceMappingURL=option-utils.js.map