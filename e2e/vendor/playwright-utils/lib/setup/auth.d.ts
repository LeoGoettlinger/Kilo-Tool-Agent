/**
 * Interface representing the minimum required credentials for authentication.
 */
export interface Authenticatable {
    /** The email address or username used for authentication */
    emailAddress: string;
    /** The password used for authentication */
    password: string;
}
/**
 * Configuration options for authentication utilities
 */
export interface AuthOptions {
    /** Base directory for storing auth files (defaults to process.cwd()) */
    baseDir?: string;
    /** Name of the auth directory (defaults to '.auth') */
    authDirName?: string;
}
/**
 * Return the saved state path for the profile.
 *
 * Any new users should be added to `auth.setup.ts` to include their session data in the startup of the tests.
 *
 * @param credentials - The credentials object with emailAddress
 * @param options - Optional configuration options
 * @returns The path to the saved state file
 */
export declare const getSavedState: (credentials: Authenticatable, options?: AuthOptions) => string;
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
export declare const saveUserStorage: (credentials: Authenticatable, loginPageFactory: () => Promise<{
    logInSuccessfully: (credentials: Authenticatable) => Promise<void>;
}>, options?: AuthOptions) => Promise<void>;
//# sourceMappingURL=auth.d.ts.map