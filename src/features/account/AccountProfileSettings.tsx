import { useState } from "react";
import type { AccountSession } from "../../services/accountTypes";
import { accountSignInMethods } from "./accountPresentation";

export default function AccountProfileSettings({
  account,
  busy,
  onSave,
  onResetPassword,
  onNewsletterChange,
  onOpenDataRights,
}: {
  account: AccountSession;
  busy: boolean;
  onSave: (input: {
    displayName: string;
    nickname: string;
    avatar?: File;
    removeAvatar?: boolean;
  }) => void;
  onResetPassword: () => void;
  onNewsletterChange: (subscribed: boolean) => Promise<boolean>;
  onOpenDataRights: () => void;
}) {
  const [displayName, setDisplayName] = useState(account.displayName ?? "");
  const [nickname, setNickname] = useState(account.nickname ?? "");
  const [avatar, setAvatar] = useState<File>();
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(
    Boolean(account.newsletterSubscribed),
  );
  const [newsletterBusy, setNewsletterBusy] = useState(false);
  const signInMethods = accountSignInMethods(account.providers);
  return (
    <form className="account-profile account-security" onSubmit={(event) => {
      event.preventDefault();
      onSave({
        displayName,
        nickname,
        ...(avatar ? { avatar } : {}),
        removeAvatar,
      });
    }}>
      <div className="account-security__layout">
        <div className="account-security__main">
          <section className="account-security__section" aria-labelledby="account-identity-title">
            <header><h3 id="account-identity-title">Profile</h3><span>Visible to collaborators</span></header>
            <div className="account-security__identity">
              <div className="account-profile__avatar">
                <div className="account-avatar account-avatar--large" aria-hidden="true">
                  {account.avatarSrc && !removeAvatar
                    ? <img src={account.avatarSrc} alt="" />
                    : <span>{(nickname || displayName || account.email || "A").slice(0, 1).toUpperCase()}</span>}
                </div>
                <div>
                  <strong>{displayName || account.email}</strong>
                  {nickname && <small>@{nickname}</small>}
                  <i className={account.emailVerified ? "is-verified" : ""}>{account.emailVerified ? "✓ Verified account" : "Verification required"}</i>
                </div>
                <label className="account-profile__upload">Change image
                  <input type="file" accept="image/avif,image/jpeg,image/png,image/webp" onChange={(event) => {
                    const next = event.target.files?.[0];
                    setAvatar(next);
                    if (next) setRemoveAvatar(false);
                  }} />
                </label>
              </div>
              {avatar && <small>{avatar.name}</small>}
              {(account.avatarSrc || avatar) && <button type="button" className="account-profile__remove" onClick={() => { setAvatar(undefined); setRemoveAvatar(true); }}>Remove image</button>}
              <div className="account-security__fields">
                <label>Full name<input maxLength={60} required autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
                <label>Nickname<input maxLength={32} autoComplete="nickname" placeholder="creator-name" value={nickname} onChange={(event) => setNickname(event.target.value)} /><small>Letters, numbers, dots, dashes, or underscores.</small></label>
              </div>
              <button className="account-primary" disabled={busy}>{busy ? "Saving…" : "Save account profile"}</button>
            </div>
          </section>
          <section className="account-security__section" aria-labelledby="account-login-title">
            <header><h3 id="account-login-title">Email &amp; login</h3></header>
            <dl className="account-security__rows">
              <div><dt>Email address</dt><dd>{account.email || "No email available"}</dd><span>{account.emailVerified ? "Verified" : "Needs verification"}</span></div>
              <div><dt>Sign-in method</dt><dd>{signInMethods.join(", ") || "Current Firebase account"}</dd><span>Connected</span></div>
            </dl>
            {account.email && <button type="button" className="account-outline-button" disabled={busy} onClick={onResetPassword}>Send password reset email</button>}
          </section>
          <section className="account-security__section" aria-labelledby="account-communication-title">
            <header><h3 id="account-communication-title">Communication</h3></header>
            <label className="account-newsletter-setting">
              <input
                type="checkbox"
                checked={newsletterSubscribed}
                disabled={busy || newsletterBusy}
                onChange={(event) => {
                  const next = event.target.checked;
                  setNewsletterBusy(true);
                  void onNewsletterChange(next).then((saved) => {
                    if (saved) setNewsletterSubscribed(next);
                  }).finally(() => setNewsletterBusy(false));
                }}
              />
              <span><strong>LIEUVA Preview Letter</strong>Occasional product and roadmap notes. Unsubscribe here or from any email.</span>
            </label>
          </section>
        </div>
        <aside className="account-security__context">
          <section>
            <span className="account-security__icon" aria-hidden="true">◇</span>
            <h3>Account security</h3>
            <p>{account.emailVerified ? "Your email is verified and publishing is enabled." : "Verify your email before publishing or joining a team."}</p>
          </section>
          <section>
            <h3>Current session</h3>
            <p>You are signed in on this browser. LIEUVA does not expose a device-session manager yet.</p>
            <dl><div><dt>Account</dt><dd>{account.email}</dd></div><div><dt>Access</dt><dd>{account.emailVerified ? "Active now" : "Limited"}</dd></div></dl>
          </section>
          <section>
            <h3>Privacy controls</h3>
            <p>Download your account record or permanently delete it from Data &amp; rights.</p>
            <button type="button" onClick={onOpenDataRights}>Review data controls →</button>
          </section>
        </aside>
      </div>
    </form>
  );
}
