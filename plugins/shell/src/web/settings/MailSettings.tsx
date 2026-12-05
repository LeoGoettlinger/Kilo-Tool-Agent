import { useState, type FormEvent } from "react";
import {
	MailAccounts,
	type MailAutomation,
	type MailProvider,
} from "@kilo-desktop/plugin-core/contracts";
import { useDomainObject, useDomainObjectState } from "@kilo-desktop/kernel/web";
import { Button } from "@kilo-desktop/ui/components/button";
import { Input } from "@kilo-desktop/ui/components/input";
import { SettingsPageHeader } from "@kilo-desktop/ui/components/settings-page-header";

type ProviderChoice = MailProvider | "infomaniak" | "gmx" | "proton-bridge";

const IMAP_PRESETS: Record<
	Exclude<ProviderChoice, "google" | "microsoft">,
	{
		imapHost: string;
		imapPort: number;
		smtpHost: string;
		smtpPort: number;
		imapSecure: boolean;
		smtpSecure: boolean;
	}
> = {
	imap: {
		imapHost: "",
		imapPort: 993,
		smtpHost: "",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	infomaniak: {
		imapHost: "imap.infomaniak.com",
		imapPort: 993,
		smtpHost: "smtp.infomaniak.com",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	gmx: {
		imapHost: "imap.gmx.net",
		imapPort: 993,
		smtpHost: "mail.gmx.net",
		smtpPort: 465,
		imapSecure: true,
		smtpSecure: true,
	},
	"proton-bridge": {
		imapHost: "127.0.0.1",
		imapPort: 1143,
		smtpHost: "127.0.0.1",
		smtpPort: 1025,
		imapSecure: false,
		smtpSecure: false,
	},
};

const select = (state: {
	provider: MailProvider | null;
	email: string | null;
	connected: boolean;
	automation: MailAutomation;
}) => state;

/** First-party email connection and agent policy controls. */
export function MailSettings() {
	const accounts = useDomainObject(MailAccounts);
	const state = useDomainObjectState(MailAccounts, select);
	const [provider, setProvider] = useState<ProviderChoice>("google");
	const [clientId, setClientId] = useState("");
	const [email, setEmail] = useState("");
	const [imapHost, setImapHost] = useState("");
	const [imapPort, setImapPort] = useState(993);
	const [smtpHost, setSmtpHost] = useState("");
	const [smtpPort, setSmtpPort] = useState(465);
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [imapSecure, setImapSecure] = useState(true);
	const [smtpSecure, setSmtpSecure] = useState(true);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const connect = async (event: FormEvent) => {
		event.preventDefault();
		if (!accounts) return;
		setBusy(true);
		setError("");
		try {
			if (provider !== "google" && provider !== "microsoft") {
				await accounts.methods.connectImap({
					email,
					username,
					password,
					imapHost,
					imapPort,
					smtpHost,
					smtpPort,
					imapSecure,
					smtpSecure,
				});
				setPassword("");
			} else {
				await accounts.methods.startOAuth({ provider, clientId });
			}
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(false);
		}
	};
	const updateMode = async (mode: MailAutomation) => {
		try {
			await accounts?.methods.setAutomation({ mode });
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};
	return (
		<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
			<SettingsPageHeader
				title="Email"
				description="Connect an account so Kilo can search, read, and (with your permission) send email."
			/>
			{state?.connected ? (
				<section className="rounded-xl border p-5">
					<h2 className="font-semibold">Connected account</h2>
					<p className="text-muted-foreground mt-1 text-sm">
						{state.email} ·{" "}
						{state.provider === "google"
							? "Google Gmail"
							: state.provider === "microsoft"
								? "Microsoft Outlook"
								: "IMAP/SMTP"}
					</p>
					<label className="mt-5 block text-sm font-medium" htmlFor="mail-mode">
						Agent automation
					</label>
					<select
						id="mail-mode"
						className="bg-background mt-2 w-full rounded-md border p-2"
						value={state.automation}
						onChange={(e) => void updateMode(e.target.value as MailAutomation)}
					>
						<option value="read-only">Read only — sending disabled</option>
						<option value="approve-every-action">Ask before sending (recommended)</option>
						<option value="automatic">Automatic — sends without per-message confirmation</option>
					</select>
					<p className="text-muted-foreground mt-2 text-xs">
						Read-only blocks sending in the main process. Approval policy applies to new chats;
						existing chats keep their original permission rules. Kilo's app-wide safety checks still
						apply.
					</p>
					{error && (
						<p role="alert" className="text-destructive text-sm">
							{error}
						</p>
					)}
					<Button
						className="mt-4"
						variant="destructive"
						onClick={async () => {
							try {
								await accounts?.methods.disconnect({});
								setError("");
							} catch (caught) {
								setError(caught instanceof Error ? caught.message : String(caught));
							}
						}}
					>
						Disconnect account
					</Button>
				</section>
			) : (
				<form onSubmit={connect} className="flex flex-col gap-4 rounded-xl border p-5">
					<h2 className="font-semibold">Connect an account</h2>
					<p className="text-muted-foreground text-sm">
						Kilo opens the provider's sign-in page and returns to the app through a temporary
						loopback callback. Access and refresh tokens stay in your operating-system keychain.
					</p>
					<label className="text-sm">
						Provider
						<select
							className="bg-background mt-1 w-full rounded-md border p-2"
							value={provider}
							onChange={(e) => {
								const next = e.target.value as ProviderChoice;
								setProvider(next);
								if (next !== "google" && next !== "microsoft") {
									const preset = IMAP_PRESETS[next];
									setImapHost(preset.imapHost);
									setImapPort(preset.imapPort);
									setSmtpHost(preset.smtpHost);
									setSmtpPort(preset.smtpPort);
									setImapSecure(preset.imapSecure);
									setSmtpSecure(preset.smtpSecure);
								}
							}}
						>
							<option value="google">Google Gmail</option>
							<option value="microsoft">Microsoft Outlook / 365</option>
							<option value="infomaniak">Infomaniak</option>
							<option value="gmx">GMX</option>
							<option value="proton-bridge">Proton Mail Bridge</option>
							<option value="imap">Other IMAP/SMTP provider</option>
						</select>
					</label>
					{provider !== "google" && provider !== "microsoft" ? (
						<>
							<label className="text-sm">
								Account email
								<Input
									className="mt-1"
									type="email"
									required
									value={email}
									onChange={(e) => setEmail(e.target.value)}
								/>
							</label>
							<label className="text-sm">
								IMAP server host
								<Input
									className="mt-1"
									required
									value={imapHost}
									onChange={(e) => setImapHost(e.target.value)}
									placeholder="imap.example.com"
								/>
							</label>
							<label className="text-sm">
								IMAP port
								<Input
									className="mt-1"
									type="number"
									min={1}
									max={65535}
									required
									value={imapPort}
									onChange={(e) => setImapPort(Number(e.target.value))}
								/>
							</label>
							<label className="text-sm">
								SMTP server host
								<Input
									className="mt-1"
									required
									value={smtpHost}
									onChange={(e) => setSmtpHost(e.target.value)}
									placeholder="smtp.example.com"
								/>
							</label>
							<label className="text-sm">
								SMTP port
								<Input
									className="mt-1"
									type="number"
									min={1}
									max={65535}
									required
									value={smtpPort}
									onChange={(e) => setSmtpPort(Number(e.target.value))}
								/>
							</label>
							<label className="text-sm">
								Username
								<Input
									className="mt-1"
									required
									autoComplete="username"
									value={username}
									onChange={(e) => setUsername(e.target.value)}
								/>
							</label>
							<label className="text-sm">
								App password
								<Input
									className="mt-1"
									type="password"
									required
									autoComplete="new-password"
									value={password}
									onChange={(e) => setPassword(e.target.value)}
								/>
							</label>
							<label className="flex items-center gap-2 text-sm">
								<input
									type="checkbox"
									checked={imapSecure}
									onChange={(e) => setImapSecure(e.target.checked)}
								/>
								IMAP uses implicit TLS (clear only for IMAP STARTTLS)
							</label>
							<label className="flex items-center gap-2 text-sm">
								<input
									type="checkbox"
									checked={smtpSecure}
									onChange={(e) => setSmtpSecure(e.target.checked)}
								/>
								SMTP uses implicit TLS (clear for SMTP STARTTLS, commonly port 587)
							</label>
							<p className="text-muted-foreground text-xs">
								Use the provider's official server settings and an app password where available. TLS
								certificate validation is always enabled; Proton Bridge's local self-signed
								certificate is not accepted unless trusted by the operating system.
							</p>
						</>
					) : (
						<>
							<label className="text-sm">
								OAuth application client ID
								<Input
									className="mt-1 font-mono"
									autoComplete="off"
									required
									value={clientId}
									onChange={(e) => setClientId(e.target.value)}
								/>
							</label>
							<p className="text-muted-foreground text-xs">
								Create an OAuth desktop/public-client app. Gmail requires `gmail.readonly` and
								`gmail.send`; Microsoft Graph requires delegated `Mail.Read`, `Mail.Send` and
								`User.Read` permissions.
							</p>
						</>
					)}
					{error && (
						<p role="alert" className="text-destructive text-sm">
							{error}
						</p>
					)}
					<Button type="submit" disabled={busy || !accounts}>
						{busy ? "Connecting…" : "Connect account"}
					</Button>
				</form>
			)}
		</div>
	);
}
