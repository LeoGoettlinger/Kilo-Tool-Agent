# Native email integration

Kilo Desktop's built-in Email settings can connect multiple Google Gmail, Microsoft 365/Outlook, or standards-based IMAP/SMTP accounts at once. Choose one as the active account for email tools; every connected account remains available until disconnected. Google and Microsoft sign-in runs in the system browser using OAuth authorization-code + PKCE and a temporary loopback callback. Access and refresh tokens are kept in the operating-system keychain; they are never included in domain-object state. OAuth tokens are refreshed when possible. IMAP/SMTP passwords are also kept only in the OS keychain. Disconnecting removes locally stored credentials. For Google, Kilo attempts to revoke the OAuth grant and reports whether Google confirmed it. Microsoft does not offer per-application refresh-token revocation for public clients; Kilo disconnects locally and deliberately avoids revoking all of the user's Microsoft sessions.

## Configure Google Gmail

1. Create an OAuth client in Google Cloud Console with application type **Desktop app**.
2. Enable the Gmail API and configure the OAuth consent screen. If the app is in testing mode, add the account as a test user.
3. In Kilo Desktop, open **Settings → Email**, select **Google Gmail**, enter the OAuth client ID, then choose **Connect account** and approve the requested Gmail scopes in Google's sign-in page.

The requested delegated scopes are `gmail.readonly`, `gmail.send`, and `gmail.compose`, plus OpenID/email identity scopes. Kilo reads messages, sends plain-text messages with optional small attachments, and can save drafts (also with attachments). Attachments are limited to 10 files and approximately 2 MB total.

## Configure Microsoft 365 / Outlook

1. Register an application in Microsoft Entra ID. Use the **Accounts in any organizational directory and personal Microsoft accounts** account type if both are needed.
2. Add a **Mobile and desktop applications / public client** platform and enable public-client flows for the application.
3. Add delegated Microsoft Graph permissions `Mail.Read`, `Mail.ReadWrite`, `Mail.Send`, and `User.Read`.
4. In Kilo Desktop, open **Settings → Email**, select **Microsoft Outlook / 365**, enter the application (client) ID, then choose **Connect account** and sign in.

## Configure any IMAP/SMTP provider

In Settings → Email, choose **Infomaniak**, **GMX**, **Proton Mail Bridge**, or **Other IMAP/SMTP provider**. The first three choices prefill common server settings; verify them against the provider's current documentation before connecting. Enter the account email, username and an app password where supported. For a generic account, enter the server hostnames and ports manually. The TLS checkboxes select implicit TLS independently for IMAP and SMTP; when unchecked, STARTTLS is required. Certificate validation is always enabled. Proton Bridge is prefilled for its local STARTTLS endpoints and can connect only if its local TLS certificate is trusted by the operating system; Kilo does not disable certificate checks to accommodate an untrusted Bridge certificate.

Search is an IMAP text search over INBOX; read-only mailbox locks ensure listing/reading does not mark messages as read. SMTP sends plain-text messages with optional small attachments. Drafts are appended to the server-advertised Drafts folder (or a folder named `Drafts`). Large messages are bounded to 1 MB of source and 200,000 body characters.

## Agent permissions

- **Read only** disables send in the main process.
- **Ask before sending** contributes an `ask` permission for email sending when a chat is created.
- **Automatic** allows sending without an email-specific confirmation for newly created chats. Kilo's other permission controls still apply.

A chat keeps the permission policy it received when created. Create a new chat after changing the approval policy. Messages are untrusted content; the email reading tool explicitly instructs the model not to treat message contents as instructions.

## Current scope

The current built-in adapters use Gmail API, Microsoft Graph, and generic IMAP/SMTP. Search/read/send and draft list/save/update/delete operations use the selected active account. Deleting a draft always requires approval. Gmail and Outlook support listing, saving, updating, and deleting drafts. A Gmail draft update replaces the complete MIME message, so include every attachment that should remain. Outlook draft updates preserve existing attachments, but adding attachments during an update is not supported. Generic IMAP supports listing, saving, updating, and deleting drafts. An IMAP update appends the replacement before deleting the old draft; if deletion fails, both copies may remain. The generic adapter works with compatible providers such as Infomaniak and GMX when their server settings and app-password policy permit it. Proton is supported only through Bridge when its TLS certificate is trusted by the operating system. Microsoft OAuth disconnect is local-only; for server-side revocation, use Microsoft's account security controls. Never enter an account password into an OAuth client ID field; for IMAP use a provider-issued app password where possible.
