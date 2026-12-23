import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { AccountSession } from "../../services/accountTypes";
import { hashApplicationUrl } from "../../services/spaceRoutes";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import {
  accountSectionFromUrl,
  accountSectionTitle,
  accountSectionUrl,
  type AccountSection,
} from "./accountPresentation";
import "./accountDialog.css";

type AccountModule = typeof import("../../services/accountService");
const AdminEntry = lazy(() => import("../admin/AdminEntry"));
const CreatorProfileSettings = lazy(() => import("./CreatorProfileSettings").then((module) => ({
  default: module.CreatorProfileSettings,
})));

const AccountRooms = lazy(() => import("./AccountRooms"));
export type { AccountRoomFilter } from "./AccountRooms";

const AccountProfileSettings = lazy(() => import("./AccountProfileSettings"));

function AccountDataRights({
  account,
  busy,
  onExport,
  onDelete,
}: {
  account: AccountSession;
  busy: boolean;
  onExport: () => void;
  onDelete: (password?: string) => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const usesGoogle = account.providers.includes("google.com");
  const needsPassword = account.providers.includes("password") && !usesGoogle;
  return (
    <section className="account-data-rights" aria-labelledby="account-data-rights-title">
      <div className="account-profile__heading">
        <div><p className="eyebrow">Data &amp; rights</p><h3 id="account-data-rights-title">Your data. Your decision.</h3></div>
        <span>Account-wide controls</span>
      </div>
      <article className="account-data-card">
        <div>
          <strong>Download account data</strong>
          <p>Exports your profile, private Room Lab plans, newsletter preference, owned Space manifests, revision/media references, roles, invitations, and account-linked drafts stored in this browser.</p>
        </div>
        <button type="button" disabled={busy} onClick={onExport}>{busy ? "Preparing…" : "Download JSONL"}</button>
        <small>This is a resumable traversal, not one instant snapshot: activity during the export may appear in a later section, and the file records its start time. Media stays in Storage and is represented by paths and metadata. Large exports require a browser that supports streaming a file to disk; the fallback is capped at 64 MiB.</small>
      </article>
      <article className="account-data-card account-data-card--danger">
        <div>
          <strong>Delete account permanently</strong>
          <p>Deletes your private Room Lab plans, owned Spaces, all published revisions and media, profile/avatar, invitations, newsletter state, and your sign-in. Roles in Spaces owned by others are removed; those Spaces are not deleted.</p>
        </div>
        {!confirming ? (
          <button type="button" className="is-danger" disabled={busy} onClick={() => setConfirming(true)}>Start deletion</button>
        ) : (
          <div className="account-delete-confirmation">
            <p><strong>Irreversible.</strong> There is no account-level recovery window in this preview. Export first if you need a record.</p>
            {needsPassword && <label>Current password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
            {usesGoogle && <p>Google will ask you to confirm your account again.</p>}
            <label>Type DELETE<input autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
            <div>
              <button type="button" onClick={() => {
                setConfirming(false);
                setConfirmation("");
                setPassword("");
              }} disabled={busy}>Cancel</button>
              <button
                type="button"
                className="is-danger"
                disabled={busy || confirmation !== "DELETE" || (needsPassword && !password)}
                onClick={() => void onDelete(password || undefined)}
              >{busy ? "Deleting…" : "Delete account"}</button>
            </div>
          </div>
        )}
        <small>If a server step fails, the UI reports an incomplete operation and keeps authentication until the deletion can be retried.</small>
      </article>
      <p className="account-data-rights__policy">This early-access service does not yet state a legal backup-retention period or production controller/contact. Those owner decisions remain open. <a href={hashApplicationUrl("/data", window.location.href)}>Read the current data and rights notice.</a></p>
    </section>
  );
}

export function AccountDialog({
  open,
  onClose,
  onSessionChange,
  presentation = "dialog",
}: {
  open: boolean;
  onClose: () => void;
  onSessionChange?: (session: AccountSession | null) => void;
  presentation?: "dialog" | "page";
}) {
  const dialog = useRef<HTMLElement>(null);
  const [service, setService] = useState<AccountModule>();
  const [session, setSession] = useState<AccountSession | null>(null);
  const [mode, setMode] = useState<"signin" | "create">("create");
  const [section, setSection] = useState<AccountSection>(() => (
    presentation === "page" ? accountSectionFromUrl(window.location.href) : "rooms"
  ));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [newsletterOptIn, setNewsletterOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  useDialogFocus(dialog, onClose, undefined, open && presentation === "dialog");

  useEffect(() => {
    if (!open) return;
    let active = true;
    let unsubscribe: () => void = () => undefined;
    void import("../../services/accountService").then((module) => {
      if (!active) return;
      setService(module);
      unsubscribe = module.subscribeAccount((next) => {
        if (!active) return;
        setSession(next);
        onSessionChange?.(next);
        if (next && !next.isAnonymous) {
          void module.hydrateAccountSession(next).then((hydrated) => {
            if (!active || !hydrated) return;
            setSession(hydrated);
            onSessionChange?.(hydrated);
          }).catch((caught) => console.warn("Account profile unavailable.", caught));
        }
      });
      void module.currentAccountSession().then((next) => {
        if (!active) return;
        setSession(next);
        onSessionChange?.(next);
        if (next && !next.isAnonymous) {
          void module.hydrateAccountSession(next).then((hydrated) => {
            if (!active || !hydrated) return;
            setSession(hydrated);
            onSessionChange?.(hydrated);
          }).catch((caught) => console.warn("Account profile unavailable.", caught));
        }
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [onClose, onSessionChange, open]);

  if (!open) return null;
  const account = session && !session.isAnonymous ? session : null;
  const run = async (action: () => Promise<AccountSession | null | void>) => {
    if (!service || busy) return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      const next = await action();
      if (next) {
        setSession(next);
        onSessionChange?.(next);
      }
    } catch (caught) {
      setError(service.accountErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  const pageTitle = accountSectionTitle(section);
  const applicationHome = hashApplicationUrl("/", window.location.href);
  const createSpaceUrl = hashApplicationUrl("/create", window.location.href);
  const selectSection = (next: AccountSection) => {
    setSection(next);
    if (presentation === "page") {
      window.history.replaceState(null, "", accountSectionUrl(next, window.location.href));
    }
  };

  return (
    <div className={`account-backdrop ${presentation === "page" ? "account-backdrop--page" : ""}`} onMouseDown={(event) => {
      if (presentation === "dialog" && event.target === event.currentTarget) onClose();
    }}>
      <section
        ref={dialog}
        className={`account-dialog ${presentation === "page" ? "account-dialog--page" : ""}`}
        data-account-section={section}
        role={presentation === "dialog" ? "dialog" : undefined}
        aria-modal={presentation === "dialog" ? "true" : undefined}
        aria-labelledby="account-dialog-title"
        tabIndex={-1}
      >
        {presentation === "page" && (
          <header className="account-platform-header">
            <a className="account-platform-header__brand" href={applicationHome} aria-label="LIEUVA home"><i aria-hidden="true">L</i><strong>LIEUVA</strong></a>
            <nav aria-label="LIEUVA navigation">
              <a href={applicationHome}>LIEUVA home</a>
              <a href="/creator-hub">Creator Hub</a>
              <a href={createSpaceUrl}>Create a Space</a>
            </nav>
            {account && <span className="account-platform-header__user"><b>{(account.nickname || account.displayName || account.email || "A").slice(0, 1).toUpperCase()}</b>{account.nickname || account.displayName || "Account"}</span>}
          </header>
        )}
        <div className={`account-page-layout ${account ? "" : "account-page-layout--guest"}`}>
          {presentation === "page" && account && (
            <aside className="account-local-nav" aria-label="Account sections">
              <div className="account-local-nav__sections">
                <button type="button" aria-current={section === "rooms" ? "page" : undefined} onClick={() => selectSection("rooms")}><span aria-hidden="true">01</span>My Spaces</button>
                <button type="button" aria-current={section === "creator" ? "page" : undefined} onClick={() => selectSection("creator")}><span aria-hidden="true">02</span>Public profile</button>
                <button type="button" aria-current={section === "account" ? "page" : undefined} onClick={() => selectSection("account")}><span aria-hidden="true">03</span>Account &amp; security</button>
                <button type="button" aria-current={section === "data" ? "page" : undefined} onClick={() => selectSection("data")}><span aria-hidden="true">04</span>Data &amp; rights</button>
              </div>
              <span className="account-local-nav__scroll-cue" aria-hidden="true">Swipe settings <b>→</b></span>
              <div className="account-local-nav__product">
                <a href="/creator-hub">Creator Hub <span aria-hidden="true">↗</span></a>
                <a href={createSpaceUrl}>Create a Space <span aria-hidden="true">↗</span></a>
              </div>
              <div className="account-local-nav__identity">
                <div className="account-avatar" aria-hidden="true">{account.avatarSrc ? <img src={account.avatarSrc} alt="" /> : (account.nickname || account.displayName || account.email || "A").slice(0, 1).toUpperCase()}</div>
                <span><strong>{account.displayName || account.email}</strong>{account.nickname && <small>@{account.nickname}</small>}</span>
              </div>
            </aside>
          )}
          <div className="account-page-content">
        <button className="account-dialog__close" onClick={onClose} aria-label={presentation === "page" ? "Back to LIEUVA" : "Close account"}>
          {presentation === "page" ? "← Home" : "×"}
        </button>
        {account ? (
          <>
            {presentation === "page" ? (
              <div className="account-page-heading">
                <div><p className="eyebrow">Account settings</p><h1 id="account-dialog-title">{pageTitle}</h1></div>
                <a href="/creator-hub">Open Creator Hub <span aria-hidden="true">↗</span></a>
              </div>
            ) : (
              <><p className="eyebrow">LIEUVA account</p><h2 id="account-dialog-title">Your work.<br /><em>One place.</em></h2></>
            )}
            {(presentation !== "page" || section === "account" || !account.emailVerified) && <div className="account-overview-card">
              <div className="account-identity">
                <div className="account-avatar" aria-hidden="true">
                  {account.avatarSrc
                    ? <img src={account.avatarSrc} alt="" />
                    : <span>{(account.nickname || account.displayName || account.email || "A").slice(0, 1).toUpperCase()}</span>}
                </div>
                <div>
                  <strong>{account.displayName || account.email}</strong>
                  {account.nickname && <small>@{account.nickname}</small>}
                  <span>{account.email}</span>
                  <i className={account.emailVerified ? "is-verified" : ""}>
                    {account.emailVerified ? "Verified account" : "Email verification required"}
                  </i>
                </div>
              </div>
              <div className="account-plan-card">
                <span>Current access</span>
                <strong>Light Preview</strong>
                <p>{account.emailVerified ? "Publishing and collaboration enabled." : "Verify email to publish."}</p>
                <i>Free now</i>
              </div>
            </div>}
            {presentation !== "page" && <div className="account-tabs account-tabs--settings" role="tablist" aria-label="Account settings">
              <button role="tab" aria-selected={section === "rooms"} onClick={() => selectSection("rooms")}>My Spaces</button>
              <button role="tab" aria-selected={section === "creator"} onClick={() => selectSection("creator")}>Public profile</button>
              <button role="tab" aria-selected={section === "account"} onClick={() => selectSection("account")}>Account &amp; security</button>
              <button role="tab" aria-selected={section === "data"} onClick={() => selectSection("data")}>Data &amp; rights</button>
            </div>}
            {presentation !== "page" && <a className="account-creator-space-link" href="/creator-hub">
              Open Creator Hub <span aria-hidden="true">→</span>
            </a>}
            {account.emailVerified && section === "rooms" && (
              <Suspense fallback={<p className="account-section-loading" role="status">Loading My Spaces…</p>}>
                <AccountRooms key={account.uid} session={account} />
              </Suspense>
            )}
            {account.emailVerified && (section === "rooms" || section === "account") && (
              <Suspense fallback={null}><AdminEntry key={account.uid} /></Suspense>
            )}
            {account.emailVerified && section === "creator" && (
              <Suspense fallback={<p className="account-section-loading" role="status">Loading public profile editor…</p>}>
                <CreatorProfileSettings account={account} />
              </Suspense>
            )}
            {section === "account" && (
              <Suspense fallback={<p className="account-section-loading" role="status">Loading account settings…</p>}>
                <AccountProfileSettings
                  key={`${account.uid}:${account.displayName ?? ""}:${account.nickname ?? ""}:${account.avatarSrc ?? ""}`}
                  account={account}
                  busy={busy}
                  onSave={(input) => void run(async () => {
                    const next = await service?.saveAccountProfile({
                      ...input,
                    });
                    setMessage("Profile saved.");
                    return next;
                  })}
                  onResetPassword={() => void run(async () => {
                      await service?.requestPasswordReset(account.email!);
                      setMessage("Password reset email sent.");
                    })}
                  onNewsletterChange={async (subscribed) => {
                    if (!service || busy) return false;
                    setBusy(true);
                    setError(undefined);
                    setMessage(undefined);
                    try {
                      const result = await service.setNewsletterPreference(
                        subscribed,
                        "account-settings",
                      );
                      const next = { ...account, newsletterSubscribed: subscribed };
                      setSession(next);
                      onSessionChange?.(next);
                      setMessage(subscribed
                        ? result.welcomeQueued
                          ? "Subscribed. Your first LIEUVA letter is queued."
                          : "LIEUVA letters enabled."
                        : "Newsletter unsubscribed. Your account stays active.");
                      return true;
                    } catch (caught) {
                      setError(service.accountErrorMessage(caught));
                      return false;
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onOpenDataRights={() => selectSection("data")}
                />
              </Suspense>
            )}
            {section === "data" && (
              <AccountDataRights
                account={account}
                busy={busy}
                onExport={() => void run(async () => {
                  const result = await service?.downloadAccountExport();
                  setMessage(`Account export downloaded${result ? ` with ${result.localDrafts} local linked draft${result.localDrafts === 1 ? "" : "s"}` : ""}.`);
                })}
                onDelete={async (currentPassword) => {
                  if (!service || busy) return;
                  setBusy(true);
                  setError(undefined);
                  setMessage(undefined);
                  try {
                    await service.deleteCurrentAccount(currentPassword);
                    setSession(null);
                    onSessionChange?.(null);
                    onClose();
                    window.location.assign(hashApplicationUrl("/", window.location.href));
                    window.scrollTo(0, 0);
                  } catch (caught) {
                    setError(service.accountErrorMessage(caught));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            )}
            {!account.emailVerified && (
              <div className="account-verification">
                <p>Verify your email before publishing or joining a team.</p>
                <button onClick={() => void run(async () => {
                  await service?.resendAccountVerification();
                  setMessage("Verification email queued. Check your inbox shortly.");
                })} disabled={busy}>Resend email</button>
                <button onClick={() => void run(async () => {
                  const next = await service?.refreshAccount();
                  setMessage(next?.emailVerified ? "Email verified." : "Verification is not complete yet.");
                  return next;
                })} disabled={busy}>I verified</button>
              </div>
            )}
            <p className="account-note">LIEUVA Early Access is available now. Public Spaces can be listed in Explore Spaces; unlisted and private Spaces stay in Your Spaces. Professional plans and additional tools are in development—billing is not active.</p>
            <button className="account-secondary" onClick={() => void run(async () => {
              await service?.signOutAccount();
              setSession(null);
              onSessionChange?.(null);
              setMessage("Signed out. Local drafts remain on this device.");
            })} disabled={busy}>Sign out</button>
          </>
        ) : (
          <>
            <p className="eyebrow">LIEUVA account</p>
            <h2 id="account-dialog-title">Keep control<br /><em>of your Spaces.</em></h2>
            <p className="account-lead">Publish a guest Space without signing up: no profile. Request up to 7 days in Explore, if approved. Accounts add updates, private access and Creator features.</p>
            <div className="account-tabs" role="tablist" aria-label="Account action">
              <button role="tab" aria-selected={mode === "create"} onClick={() => setMode("create")}>Create account</button>
              <button role="tab" aria-selected={mode === "signin"} onClick={() => setMode("signin")}>Sign in</button>
            </div>
            <label className="account-newsletter-consent">
              <input type="checkbox" checked={newsletterOptIn} onChange={(event) => setNewsletterOptIn(event.target.checked)} />
              <span><strong>Send me the LIEUVA Preview Letter.</strong>One welcome edition now, plus occasional honest product and roadmap updates. Optional. Unsubscribe anytime. <a href={hashApplicationUrl("/data", window.location.href)}>Data notice</a>.</span>
            </label>
            <button className="account-google" disabled={!service || busy} onClick={() => void run(async () => {
              const next = mode === "create"
                ? await service?.createOrUpgradeGoogleAccount()
                : await service?.signInGoogleAccount();
              if (newsletterOptIn && next) {
                try {
                  const result = await service?.setNewsletterPreference(
                    true,
                    mode === "create" ? "google-create" : "google-signin",
                  );
                  setMessage(result?.welcomeQueued
                    ? "Google account ready. Your LIEUVA letter is queued."
                    : "Google account ready. LIEUVA letters enabled.");
                } catch {
                  setMessage("Google account ready. Newsletter signup needs a retry in Profile & settings.");
                }
              } else setMessage("Google account ready.");
              return next;
            })}>Continue with Google</button>
            <div className="account-divider"><span>or use email</span></div>
            <form onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const next = mode === "create"
                  ? await service?.createOrUpgradeEmailAccount(email, password, displayName)
                  : await service?.signInEmailAccount(email, password);
                if (newsletterOptIn && next) {
                  try {
                    const result = await service?.setNewsletterPreference(
                      true,
                      mode === "create" ? "email-create" : "email-signin",
                    );
                    setMessage(mode === "create"
                      ? result?.welcomeQueued
                        ? "Account created. Verification and LIEUVA letter queued."
                        : "Account created. Check your email to verify it."
                      : "Signed in. LIEUVA letters enabled.");
                  } catch {
                    setMessage(mode === "create"
                      ? "Account created. Check your email to verify it. Newsletter signup needs a retry in Profile & settings."
                      : "Signed in. Newsletter signup needs a retry in Profile & settings.");
                  }
                } else setMessage(mode === "create" ? "Account created. Check your email to verify it." : "Signed in.");
                return next;
              });
            }}>
              {mode === "create" && <label>Your name<input type="text" autoComplete="name" maxLength={60} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>}
              <label>Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
              <label>Password<input type="password" autoComplete={mode === "create" ? "new-password" : "current-password"} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              <button className="account-primary" disabled={!service || busy}>{busy ? "Working…" : mode === "create" ? "Create account" : "Sign in"}</button>
            </form>
            {mode === "signin" && (
              <button className="account-reset" disabled={!email || busy} onClick={() => void run(async () => {
                await service?.requestPasswordReset(email);
                setMessage("Password reset email sent.");
              })}>Forgot password?</button>
            )}
            <p className="account-note">Your local Project stays on this device. Creating a new account here preserves your guest identity; signing into an existing account does not transfer guest Spaces. Verified accounts can manage live Spaces. <a href={hashApplicationUrl("/data", window.location.href)}>Read the preview data &amp; rights notice.</a></p>
          </>
        )}
        {(message || error) && <p className={error ? "account-message is-error" : "account-message"} role={error ? "alert" : "status"}>{error || message}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

export function AccountButton({
  light = false,
  onSessionChange,
  open: controlledOpen,
  onOpenChange,
}: {
  light?: boolean;
  onSessionChange?: (session: AccountSession | null) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [session, setSession] = useState<AccountSession | null>(null);
  const onSessionChangeRef = useRef(onSessionChange);
  useEffect(() => {
    onSessionChangeRef.current = onSessionChange;
  }, [onSessionChange]);
  const open = controlledOpen ?? internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);
  const handleSessionChange = useCallback(
    (next: AccountSession | null) => {
      setSession(next);
      onSessionChangeRef.current?.(next);
    },
    [],
  );
  useEffect(() => {
    let active = true;
    let unsubscribe: () => void = () => undefined;
    void import("../../services/accountService").then((service) => {
      if (!active) return;
      const sync = (next: AccountSession | null) => {
        if (!active) return;
        handleSessionChange(next);
        if (next && !next.isAnonymous) {
          void service.hydrateAccountSession(next).then((hydrated) => {
            if (active) handleSessionChange(hydrated);
          }).catch((caught) => console.warn("Account profile unavailable.", caught));
        }
      };
      unsubscribe = service.subscribeAccount(sync);
      void service.currentAccountSession().then(sync);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [handleSessionChange]);
  const signedIn = Boolean(session && !session.isAnonymous);
  const accountLabel = signedIn
    ? session?.nickname || session?.displayName?.split(" ")[0] || "Account"
    : "Account";
  return (
    <>
      <button
        type="button"
        className={`account-entry ${light ? "account-entry--light" : ""} ${signedIn ? "is-signed-in" : ""}`}
        onClick={() => {
          if (signedIn && controlledOpen === undefined) {
            window.location.assign(hashApplicationUrl("/account", window.location.href));
            window.scrollTo(0, 0);
            return;
          }
          setOpen(true);
        }}
        aria-label={signedIn ? `Account: ${accountLabel}` : "Open account"}
        title={signedIn ? `Signed in as ${session?.email || accountLabel}` : "Open account"}
      >
        {signedIn && (
          <span className="account-entry__avatar" aria-hidden="true">
            {session?.avatarSrc
              ? <img src={session.avatarSrc} alt="" />
              : (accountLabel.slice(0, 1).toUpperCase())}
          </span>
        )}
        <span>{accountLabel}</span>
      </button>
      <AccountDialog
        open={open}
        onClose={close}
        onSessionChange={handleSessionChange}
      />
    </>
  );
}

export function AccountPage() {
  return (
    <main className="account-page" aria-label="LIEUVA account and Space management">
      <AccountDialog
        open
        presentation="page"
        onClose={() => {
          window.location.assign(hashApplicationUrl("/", window.location.href));
          window.scrollTo(0, 0);
        }}
      />
    </main>
  );
}
