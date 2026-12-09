import { Locator, Page } from '@playwright/test';
import { ExpectOptions, ExpectTextOptions, KeyboardPressOptions, LoadstateOption, LocatorOptions, LocatorWaitOptions, MessageOrOptions, StabilityOption, TimeoutOption, VisibilityOption } from '../types/optional-parameter-types';
type InternalActionOptions = VisibilityOption & StabilityOption & Partial<LoadstateOption>;
export declare function applyVisibleFilter(locator: Locator, options?: VisibilityOption): Locator;
export declare function getPlaywrightVisibleOptions<optionType extends VisibilityOption>(options?: optionType): Omit<optionType, 'onlyVisible'> | undefined;
export declare function getPlaywrightLocatorOptions(options?: LocatorOptions & LocatorWaitOptions): Parameters<Page['locator']>[1];
export declare function getPlaywrightActionOptions<optionType extends InternalActionOptions>(options?: optionType): Omit<optionType, 'loadState' | 'onlyVisible' | 'stable'> | undefined;
export declare function getPlaywrightKeyboardPressOptions(options?: KeyboardPressOptions): KeyboardPressOptions;
export declare function getPlaywrightTimeoutOptions(options?: TimeoutOption): TimeoutOption | undefined;
export declare function getPlaywrightExpectMessage(options?: MessageOrOptions): MessageOrOptions | undefined;
export declare function getPlaywrightExpectOptions(options?: ExpectOptions & Partial<ExpectTextOptions>): (TimeoutOption & ExpectTextOptions) | undefined;
export {};
//# sourceMappingURL=option-utils.d.ts.map