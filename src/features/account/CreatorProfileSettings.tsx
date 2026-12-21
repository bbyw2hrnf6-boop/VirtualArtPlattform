import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { EmojiPicker } from "../../components/EmojiPicker";
import { insertEmojiAtSelection } from "../../components/emojiInsertion";
import {
  announceCreatorProfileUpdated,
  checkCreatorHandle,
  creatorActionErrorMessage,
  creatorCoverUrl,
  creatorHandleBase,
  creatorImageUrl,
  creatorProfileSaveLabel,
  creatorProfileSavePlan,
  creatorProfileUrl,
  loadMyCreatorProfileBundle,
  saveCreatorProfile,
  saveCreatorProfileCover,
  saveCreatorProfileImage,
  type CreatorBioFont,
  type CreatorLink,
  type CreatorProfile,
  type CreatorProfileTone,
} from "../../services/creatorProfile";
import { isValidCreatorHandle } from "../../services/spaceRoutes";
import type { AccountSession } from "../../services/accountTypes";
import { trackTelemetry } from "../../services/telemetry";
import {
  discoverCoverSource,
  galleryRepository,
  type GalleryRecord,
} from "../../services/galleryRepository";
import { galleryShareUrl } from "../../services/galleryShareUrl";
import { accountSectionUrl, isPublicProfileSpace } from "./accountPresentation";
import "./creatorProfileSettings.css";

type SaveState = "loading" | "idle" | "checking" | "saving" | "saved" | "error" | "unavailable";

function errorMessage(error: unknown): string {
  const code = typeof error === "object" && error && "code" in error
    ? String((error as { code?: unknown }).code)
    : "";
  if (code.includes("already-exists")) return "That handle is already taken. Try another.";
  if (code.includes("aborted")) return "Your profile changed since the preview. Reload to review the current images before publishing.";
  if (code.includes("failed-precondition")) return "Handle changes are limited to once every seven days.";
  if (code.includes("invalid-argument")) return "Check the handle, bio, and public links.";
  if (code.includes("unauthenticated")) return "Sign in again to save your public profile.";
  return creatorActionErrorMessage(
    error,
    "Could not confirm the changes. Check the saved profile before retrying.",
  );
}

const emptyLink = (): CreatorLink => ({ label: "", url: "" });

export function CreatorProfileSettings({ account }: { account: AccountSession }) {
  return <CreatorProfileEditor key={account.uid} account={account} />;
}

function CreatorProfileEditor({ account }: { account: AccountSession }) {
  const { uid, displayName, nickname } = account;
  const [profile, setProfile] = useState<CreatorProfile>({
    handle: "",
    displayName: "",
    bio: "",
    links: [],
    profilePublic: false,
    imagePresent: false,
    coverPresent: false,
    bioFont: "sans",
    profileTone: "paper",
  });
  const [links, setLinks] = useState<CreatorLink[]>([emptyLink()]);
  const [originalHandle, setOriginalHandle] = useState("");
  const [published, setPublished] = useState(false);
  const [confirmProfile, setConfirmProfile] = useState(false);
  const [confirmImage, setConfirmImage] = useState(false);
  const [confirmCover, setConfirmCover] = useState(false);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<SaveState>("loading");
  const [message, setMessage] = useState("Loading public profile…");
  const [image, setImage] = useState<File>();
  const [removeImage, setRemoveImage] = useState(false);
  const [cover, setCover] = useState<File>();
  const [removeCover, setRemoveCover] = useState(false);
  const [storedImageSource, setStoredImageSource] = useState("");
  const [storedCoverSource, setStoredCoverSource] = useState("");
  const [spaces, setSpaces] = useState<GalleryRecord[]>([]);
  const [spaceStatus, setSpaceStatus] = useState<"loading" | "error" | "ready">("loading");
  const bioInput = useRef<HTMLTextAreaElement>(null);
  const handleValid = isValidCreatorHandle(profile.handle);
  const publicUrl = published && originalHandle ? creatorProfileUrl(originalHandle) : "";
  const activating = profile.profilePublic && !published;
  const mediaChanged = Boolean(image || cover || removeImage || removeCover);
  const prepareOnly = activating && mediaChanged;
  const reviewing = activating && !prepareOnly;
  const disabled = ["loading", "unavailable", "saving", "checking"].includes(state);
  const clearConsent = () => {
    setConfirmProfile(false);
    setConfirmImage(false);
    setConfirmCover(false);
  };
  const completeLinks = useMemo(() => links.filter((link) => link.label.trim() || link.url.trim()), [links]);
  const imagePreview = useMemo(() => image ? URL.createObjectURL(image) : "", [image]);
  const coverPreview = useMemo(() => cover ? URL.createObjectURL(cover) : "", [cover]);
  const profileSpaces = useMemo(
    () => spaces.filter((space) => space.creatorProfileListed),
    [spaces],
  );

  useEffect(() => {
    let active = true;
    void galleryRepository.mine().then((records) => {
      if (!active) return;
      setSpaces(records.filter((record) => isPublicProfileSpace(record, uid)));
      setSpaceStatus("ready");
    }).catch(() => {
      if (active) setSpaceStatus("error");
    });
    return () => { active = false; };
  }, [uid, retry]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  useEffect(() => {
    return () => {
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [coverPreview]);

  useEffect(() => {
    let active = true;
    void loadMyCreatorProfileBundle()
      .then(({ profile: existing, imageDataUrl, coverDataUrl }) => {
        if (!active) return;
        setStoredImageSource(imageDataUrl ?? "");
        setStoredCoverSource(coverDataUrl ?? "");
        if (existing) {
          setProfile(existing);
          setPublished(existing.profilePublic);
          setLinks(existing.links.length ? existing.links : [emptyLink()]);
          setOriginalHandle(existing.handle);
        } else {
          setProfile((current) => ({
            ...current,
            handle: creatorHandleBase({ nickname, displayName }),
            displayName: [displayName, nickname].find((name) => name && !name.includes("@")) ?? "",
          }));
        }
        setState("idle");
        setMessage(existing
          ? "Public profile settings loaded."
          : "Complete your identity, then choose whether the profile is private or public.");
      })
      .catch((error) => {
        if (!active) return;
        setState("unavailable");
        setMessage(errorMessage(error));
      });
    return () => { active = false; };
  }, [uid, displayName, nickname, retry]);

  const checkHandle = async () => {
    if (!handleValid) {
      setState("error");
      setMessage("Use 3–30 lowercase letters, numbers, or single hyphens.");
      return;
    }
    if (profile.handle === originalHandle) {
      setState("idle");
      setMessage("This is your current handle.");
      return;
    }
    setState("checking");
    setMessage("Checking handle…");
    try {
      const result = await checkCreatorHandle(profile.handle);
      setState(result.available ? "idle" : "error");
      setMessage(result.available ? `@${result.handle} is available.` : `@${result.handle} is already taken.`);
    } catch (error) {
      setState("error");
      setMessage(errorMessage(error));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    if (!handleValid || !profile.displayName.trim()) {
      setState("error");
      setMessage("Enter a display name and valid handle before saving.");
      return;
    }
    if (completeLinks.some((link) => !link.label.trim() || !/^https:\/\//i.test(link.url.trim()))) {
      setState("error");
      setMessage("Each public link needs a label and a full HTTPS URL.");
      return;
    }
    const plan = creatorProfileSavePlan({
      ...profile,
      displayName: profile.displayName.trim(),
      bio: profile.bio.trim(),
      links: completeLinks.map((link) => ({ label: link.label.trim(), url: link.url.trim() })),
    }, {
      published,
      mediaChanged,
      confirmProfile,
      confirmImage: confirmImage && Boolean(storedImageSource),
      confirmCover: confirmCover && Boolean(storedCoverSource),
    });
    if (!plan) {
      setState("error");
      setMessage("Review your public details and each saved image. Remove any image you cannot preview.");
      return;
    }
    setState("saving");
    setMessage(plan.prepareOnly ? "Preparing a private preview…" : "Saving your profile…");
    clearConsent();
    let confirmed: CreatorProfile | undefined;
    try {
      const result = await saveCreatorProfile(plan.profile, plan.publicMediaConsent);
      confirmed = result.profile;
      setPublished(confirmed.profilePublic);
      setOriginalHandle(confirmed.handle);
      if (image || removeImage) await saveCreatorProfileImage(image, removeImage);
      if (cover || removeCover) await saveCreatorProfileCover(cover, removeCover);
      const refreshed = await loadMyCreatorProfileBundle();
      const savedProfile = refreshed.profile;
      if (!savedProfile) throw new Error("The saved profile could not be verified.");
      setPublished(savedProfile.profilePublic);
      setStoredImageSource(refreshed.imageDataUrl ?? "");
      setStoredCoverSource(refreshed.coverDataUrl ?? "");
      setProfile(plan.prepareOnly ? { ...savedProfile, profilePublic: true } : savedProfile);
      announceCreatorProfileUpdated(savedProfile);
      setImage(undefined);
      setRemoveImage(false);
      setCover(undefined);
      setRemoveCover(false);
      setLinks(savedProfile.links.length ? savedProfile.links : [emptyLink()]);
      setOriginalHandle(savedProfile.handle);
      setState("saved");
      setMessage(savedProfile.profilePublic
        ? "Profile saved and public."
        : plan.prepareOnly
          ? "Saved privately. Review the saved images and confirm before making your profile public."
          : "Profile saved privately.");
      trackTelemetry("creator_profile_saved", {
        mode: savedProfile.profilePublic ? "public" : "private",
        outcome: originalHandle ? "updated" : "created",
      });
    } catch (error) {
      setState("error");
      if (!confirmed) {
        setMessage(errorMessage(error));
        return;
      }
      // Never upgrade a failed or unverified media change into a public save.
      setProfile(confirmed);
      announceCreatorProfileUpdated(confirmed);
      setMessage(confirmed.profilePublic
        ? "Profile is public. We couldn’t verify the latest changes. Check the public profile before retrying."
        : "Your profile is still private. We couldn’t verify the latest changes. Check both images and try saving again.");
      if (mediaChanged) trackTelemetry("creator_profile_saved", {
        mode: confirmed.profilePublic ? "public" : "private",
        outcome: "image_failed",
      });
    }
  };

  const profilePublic = profile.profilePublic;
  const portraitSource = imagePreview
    || (!removeImage && storedImageSource)
    || (!removeImage && published && profile.imagePresent && originalHandle ? creatorImageUrl(originalHandle) : "");
  const publicCoverSource = !removeCover && published && profile.coverPresent && originalHandle
    ? creatorCoverUrl(originalHandle, profile.updatedAt)
    : "";
  const coverSource = coverPreview || (!removeCover && storedCoverSource) || publicCoverSource;
  const previewLinks = completeLinks.filter((link) => link.label.trim() && /^https:\/\//i.test(link.url.trim()));
  const insertBioEmoji = (emoji: string) => {
    const input = bioInput.current;
    const insertion = insertEmojiAtSelection(profile.bio, emoji, input?.selectionStart, input?.selectionEnd, 320);
    if (!insertion.inserted) return;
    clearConsent();
    setProfile((current) => ({ ...current, bio: insertion.value }));
    window.requestAnimationFrame(() => {
      bioInput.current?.focus();
      bioInput.current?.setSelectionRange(insertion.cursor, insertion.cursor);
    });
  };
  return (
    <form className="creator-settings" onSubmit={(event) => void submit(event)} onChange={(event) => {
      if (!(event.target as Element).closest(".creator-settings__consent")) clearConsent();
    }}>
      <div className="creator-settings__intro">
        <p>Your public profile connects your name, portfolio and Hub notes. The status shows the last confirmed choice.</p>
        <span className={published ? "is-live" : ""}>{state === "loading" ? "Loading" : state === "unavailable" ? "Status unavailable" : published ? "Public profile live" : "Private profile"}</span>
      </div>
      {state === "unavailable" && <button className="account-reset" type="button" onClick={() => {
        setState("loading");
        setMessage("Loading profile…");
        setRetry((value) => value + 1);
      }}>Retry profile</button>}
      <div className="creator-settings__layout">
        <div className="creator-settings__editor">
          <section className="creator-settings__visibility">
            <div>
              <strong>Profile visibility</strong>
              <p>Public profiles allow follows and Hub notes. Anyone can open your public link. Only eligible profiles appear in search.</p>
            </div>
            <label className="creator-settings__switch">
              <b>Make profile public</b>
              <input type="checkbox" disabled={disabled} checked={profile.profilePublic} onChange={(event) => setProfile((current) => ({ ...current, profilePublic: event.target.checked }))} />
              <span aria-hidden="true" />
            </label>
          </section>
          <fieldset disabled={disabled}>
            <legend>Identity</legend>
            <section className="creator-settings__media">
              <div className="creator-settings__portrait" aria-hidden="true">
                {portraitSource
                  ? <img src={portraitSource} alt="" />
                  : <span>{(profile.displayName || "L").slice(0, 1).toUpperCase()}</span>}
              </div>
              <div>
                <strong>Public profile image</strong>
                <p>Separate from your private account image. Cropped and served only while this profile is public.</p>
                <label className="account-profile__upload">Choose image<input type="file" accept="image/avif,image/jpeg,image/png,image/webp" onChange={(event) => { const next = event.target.files?.[0]; setImage(next); if (next) setRemoveImage(false); event.target.value = ""; }} /></label>
                {image && <small>{image.name}</small>}
                {!removeImage && (profile.imagePresent || image) && <button type="button" className="account-profile__remove" onClick={() => { clearConsent(); setImage(undefined); setRemoveImage(true); }}>Remove image</button>}
              </div>
            </section>
            <section className="creator-settings__cover-editor">
              <div className="creator-settings__cover-thumb" aria-hidden="true">
                {coverSource ? <img src={coverSource} alt="" /> : <span>Cover</span>}
              </div>
              <div>
                <strong>Title image</strong>
                <p>Add a wide image that introduces your practice. It becomes the profile cover and social sharing image.</p>
                <label className="account-profile__upload">Choose cover<input type="file" accept="image/avif,image/jpeg,image/png,image/webp" onChange={(event) => { const next = event.target.files?.[0]; setCover(next); if (next) setRemoveCover(false); event.target.value = ""; }} /></label>
                {cover && <small>{cover.name}</small>}
                {!removeCover && (profile.coverPresent || cover) && <button type="button" className="account-profile__remove" onClick={() => { clearConsent(); setCover(undefined); setRemoveCover(true); }}>Remove cover</button>}
              </div>
            </section>
            <label>Display name<input required maxLength={60} value={profile.displayName} onChange={(event) => setProfile((current) => ({ ...current, displayName: event.target.value }))} /></label>
            <label>Handle<div className="creator-settings__handle"><span>lieuva.com/creators/</span><input required minLength={3} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={profile.handle} onChange={(event) => setProfile((current) => ({ ...current, handle: event.target.value }))} /></div><small>Lowercase letters, numbers and single hyphens. Handle changes are limited to once every seven days.</small></label>
            <button type="button" className="account-reset" disabled={!handleValid || state === "checking"} onClick={() => void checkHandle()}>{state === "checking" ? "Checking…" : "Check availability"}</button>
            <label>Short bio<div style={{ position: "relative" }}><textarea ref={bioInput} style={{ paddingRight: 58 }} maxLength={320} rows={5} value={profile.bio} onChange={(event) => setProfile((current) => ({ ...current, bio: event.target.value }))} /><EmojiPicker label="Add emoji to bio" onSelect={insertBioEmoji} /></div><small>{profile.bio.length}/320 characters</small></label>
          </fieldset>
          <fieldset className="creator-settings__appearance" disabled={disabled}>
            <legend>Profile style</legend>
            <p className="creator-settings__help">Choose a controlled visual system. Your profile stays readable, fast and recognizably LIEUVA.</p>
            <div className="creator-settings__choice-group" role="radiogroup" aria-label="Bio typography">
              <strong>Bio typography</strong>
              {(["sans", "serif", "editorial"] as CreatorBioFont[]).map((font) => (
                <label className={`creator-settings__style-card creator-settings__style-card--${font}`} key={font}>
                  <input type="radio" name="bio-font" value={font} checked={profile.bioFont === font} onChange={() => setProfile((current) => ({ ...current, bioFont: font }))} />
                  <span><b>{font === "sans" ? "Modern" : font === "serif" ? "Gallery" : "Editorial"}</b><small>The work is always changing.</small></span>
                </label>
              ))}
            </div>
            <div className="creator-settings__choice-group" role="radiogroup" aria-label="Profile header color mood">
              <strong>Profile header color mood</strong>
              {(["paper", "warm", "sage", "clay", "blue", "ink"] as CreatorProfileTone[]).map((tone) => (
                <label className={`creator-settings__tone-card creator-settings__tone-card--${tone}`} key={tone}>
                  <input type="radio" name="profile-tone" value={tone} checked={profile.profileTone === tone} onChange={() => setProfile((current) => ({ ...current, profileTone: tone }))} />
                  <span aria-hidden="true" /><b>{{ paper: "Paper", warm: "Warm studio", sage: "Sage", clay: "Clay", blue: "Blue hour", ink: "Ink" }[tone]}</b>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={disabled}>
            <legend>Public links</legend>
            <p className="creator-settings__help">Add up to four deliberate links. HTTPS only.</p>
            {links.map((link, index) => (
              <div className="creator-settings__link" key={index}>
                <label>Label<input maxLength={24} placeholder="Website" value={link.label} onChange={(event) => setLinks((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item))} /></label>
                <label>HTTPS URL<input type="url" placeholder="https://example.com" value={link.url} onChange={(event) => setLinks((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, url: event.target.value } : item))} /></label>
                {links.length > 1 && <button type="button" aria-label={`Remove link ${index + 1}`} onClick={() => { clearConsent(); setLinks((current) => current.filter((_, itemIndex) => itemIndex !== index)); }}>×</button>}
              </div>
            ))}
            {links.length < 4 && <button type="button" className="account-reset" onClick={() => setLinks((current) => [...current, emptyLink()])}>Add link</button>}
          </fieldset>
          <section className="creator-settings__space-placement" aria-labelledby="hub-space-placement-title">
            <div>
              <p className="eyebrow">Hub Space placement</p>
              <h3 id="hub-space-placement-title">Choose what appears here.</h3>
              <p>Select eligible public Spaces in My Spaces. Hiding your profile leaves existing Space links unchanged.</p>
            </div>
            <dl>
              <div><dt>{spaceStatus === "ready" ? (published ? profileSpaces.length : 0) : "—"}</dt><dd>On public profile</dd></div>
              <div><dt>{spaceStatus === "ready" ? spaces.length : "—"}</dt><dd>Eligible public Spaces</dd></div>
            </dl>
            <a href={accountSectionUrl("rooms", window.location.href)}>Manage Hub placement in My Spaces <span aria-hidden="true">→</span></a>
          </section>
          {prepareOnly && <p className="creator-settings__help">Save the image changes privately first. You can then check the saved images before publishing.</p>}
          {reviewing && <fieldset className="creator-settings__consent" disabled={disabled}>
            <legend>Review public details</legend>
            <strong>{profile.displayName || "Your name"} · @{profile.handle || "your-handle"}</strong>
            <p>{spaceStatus === "ready"
              ? `${profileSpaces.length} eligible Spaces selected for your profile.`
              : "Space selections could not be confirmed yet. Check My Spaces before publishing."}</p>
            {profile.imagePresent && (storedImageSource
              ? <label><input type="checkbox" required checked={confirmImage} onChange={(event) => setConfirmImage(event.target.checked)} /><img src={storedImageSource} alt="Saved profile portrait" />Show this portrait publicly</label>
              : <p>Portrait unavailable. Remove or replace it before publishing.</p>)}
            {profile.coverPresent && (storedCoverSource
              ? <label><input type="checkbox" required checked={confirmCover} onChange={(event) => setConfirmCover(event.target.checked)} /><img src={storedCoverSource} alt="Saved profile cover" />Show this cover publicly</label>
              : <p>Cover unavailable. Remove or replace it before publishing.</p>)}
            <label><input type="checkbox" required checked={confirmProfile} onChange={(event) => setConfirmProfile(event.target.checked)} />Show my name, handle, bio, links, Hub notes and selected Spaces publicly.</label>
          </fieldset>}
          {published && !profilePublic && <p role="status">Your public profile remains visible until you save this change.</p>}
          <div className="creator-settings__actions">
            <button className="account-primary" disabled={disabled}>{prepareOnly ? (state === "saving" ? "Preparing…" : "Prepare private preview") : creatorProfileSaveLabel(published, profile.profilePublic, state === "saving")}</button>
            {published && <a href="/creator-hub#creator-profile">Open profile in Creator Hub →</a>}
            {published && publicUrl && <a href={publicUrl}>View public profile ↗</a>}
          </div>
          <p className={`creator-settings__status ${state === "error" || state === "unavailable" ? "is-error" : ""}`} role={state === "error" || state === "unavailable" ? "alert" : "status"}>{message}</p>
        </div>
        <aside className={`creator-settings__preview creator-settings__preview--${profile.profileTone}`} aria-label="Public profile preview">
          <div className="creator-settings__preview-label"><span>{profilePublic ? "Public preview · changes require saving" : "Private preview · only you"}</span></div>
          <div className="creator-settings__preview-cover" aria-label="Public profile title image">
            {coverSource && (!activating || confirmCover)
              ? <img src={coverSource} alt="Public profile title image preview" />
              : <span />}
          </div>
          <div className="creator-settings__preview-identity">
            <div className="creator-settings__preview-avatar" aria-hidden="true">
              {portraitSource && (!activating || confirmImage) ? <img src={portraitSource} alt="" /> : (profile.displayName || "L").slice(0, 1).toUpperCase()}
            </div>
            <h4>{profile.displayName.trim() || "Your public name"}</h4>
            <small>@{profile.handle || "your-handle"}</small>
            <p className={`creator-settings__preview-bio creator-settings__preview-bio--${profile.bioFont}`}>{profile.bio.trim() || "Your concise public bio will appear here."}</p>
            {previewLinks.length > 0 && <div>{previewLinks.map((link) => <a key={`${link.label}:${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer ugc nofollow">{link.label} ↗</a>)}</div>}
          </div>
          <dl className="creator-settings__preview-stats">
            <div><dt>{spaceStatus === "ready" ? profileSpaces.length : "—"}</dt><dd>Selected Spaces</dd></div>
            <div><dt>{previewLinks.length}</dt><dd>Public links</dd></div>
          </dl>
          <section className="creator-settings__preview-spaces">
            <header><strong>Hub portfolio</strong><span>{spaceStatus !== "ready" ? "Awaiting data" : profileSpaces.length ? `${profileSpaces.length} selected` : "None selected"}</span></header>
            {profileSpaces.length ? <div>{profileSpaces.slice(0, 3).map((space) => {
              const cover = discoverCoverSource(space);
              return <a href={galleryShareUrl(space.id, window.location.href)} key={space.id}><span>{cover ? <img src={cover} alt={`${space.title} Space preview image`} /> : "Space"}</span><strong>{space.title}</strong><small>Published</small></a>;
            })}</div> : <p>Choose Hub placement in My Spaces to show a Space here.</p>}
          </section>
        </aside>
      </div>
    </form>
  );
}
