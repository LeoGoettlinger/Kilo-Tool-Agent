"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveUserStorage = exports.getSavedState = void 0;
const tslib_1 = require("tslib");
const path = tslib_1.__importStar(require("path"));
const fs = tslib_1.__importStar(require("fs"));
const page_setup_1 = require("./page-setup");
const custom_logger_1 = require("./custom-logger");
const page_utils_1 = require("../utils/page-utils");
const isExpired = (cookie) => {
    const NO_EXPIRATION = -1;
    const currentTime = Date.now() / 1000; // Convert to seconds to match the cookie expiration time
    const expires = cookie.expires ?? NO_EXPIRATION;
    if (expires !== NO_EXPIRATION && expires < currentTime) {
        return true;
    }
    return false;
};
const savedStateValid = (storagePath) => {
    if (!fs.existsSync(storagePath)) {
        return false;
    }
    try {
        // Parse the JSON file and type it properly
        const storageState = JSON.parse(fs.readFileSync(storagePath, 'utf-8'));
        const hasExpiredCookies = storageState.cookies.some(isExpired);
        return !hasExpiredCookies;
    }
    catch (error) {
        custom_logger_1.logger.error(`Error parsing storage state file ${storagePath}:`, error);
        return false;
    }
};
/**
 * Return the saved state path for the profile.
 *
 * Any new users should be added to `auth.setup.ts` to include their session data in the startup of the tests.
 *
 * @param credentials - The credentials object with emailAddress
 * @param options - Optional configuration options
 * @returns The path to the saved state file
 */
const getSavedState = (credentials, options = {}) => {
    // Default to the current working directory if no baseDir is provided
    const rootDir = options.baseDir ?? process.cwd();
    const authDirName = options.authDirName ?? '.auth';
    // Create the auth directory if it doesn't exist
    const authDir = path.join(rootDir, authDirName);
    if (!fs.existsSync(authDir)) {
        fs.mkdirSync(authDir, { recursive: true });
    }
    return path.join(authDir, `${credentials.emailAddress}.json`);
};
exports.getSavedState = getSavedState;
/**
 * Save user state to the cached directory. This will check if the state already exists and is valid
 * and skip the login steps.
 *
 * @example
 *   import { saveUserStorage, Authenticatable, test as setup } from '@anaconda/playwright-utils';
 *   import { AllUsers, User } from '@tests/data/users';
 *   import { LoginPage } from '@tests/pages/auth/login-page';
 *   setup.describe.configure({ mode: 'parallel' });
 *
 *   // Authenticate each user that our tests use.
 *   AllUsers.forEach((profile: User) => {
 *     setup(`Save User Storage for ${profile.emailAddress}`, async () => {
 *       await saveUserStorage(profile, LoginPage.goToLoginPage);
 *     });
 *   });
 *
 * @param credentials - The credentials to use for authentication
 * @param loginPageFactory - A function that creates and returns a login page
 * @param options - Optional configuration options
 */
const saveUserStorage = async (credentials, loginPageFactory, options = {}) => {
    const storagePath = (0, exports.getSavedState)(credentials, options);
    const shouldSkip = savedStateValid(storagePath);
    page_setup_1.test.skip(shouldSkip, 'Skipping saving storage state as cookies are valid with proper origin');
    custom_logger_1.logger.info(`Saving User Storage for ${credentials.emailAddress}`);
    // Get login page using the provided factory function
    const loginPage = await loginPageFactory();
    await loginPage.logInSuccessfully(credentials);
    await (0, page_utils_1.saveStorageState)(storagePath);
};
exports.saveUserStorage = saveUserStorage;
//# sourceMappingURL=auth.js.map