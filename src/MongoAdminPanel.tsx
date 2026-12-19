import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { apiRequest } from "./api";
import type { ContactLink, WorkItem } from "./siteContent";
import { getSafeUrl } from "./siteContent";

interface AdminPanelProps {
  onClose: () => void;
  onContentUpdated: () => Promise<void>;
}

interface ContactDraft {
  platform: string;
  label: string;
  url: string;
}

interface WorkDraft {
  title: string;
  description: string;
  video_url: string;
}

const emptyContact: ContactDraft = { platform: "", label: "", url: "" };
const emptyWork: WorkDraft = { title: "", description: "", video_url: "" };
const maxWorkImageSize = 4 * 1024 * 1024;
const supportedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function MongoAdminPanel({ onClose, onContentUpdated }: AdminPanelProps) {
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<"work" | "contacts">("work");
  const [password, setPassword] = useState("");
  const [contacts, setContacts] = useState<ContactLink[]>([]);
  const [works, setWorks] = useState<WorkItem[]>([]);
  const [contactDraft, setContactDraft] = useState<ContactDraft>(emptyContact);
  const [workDraft, setWorkDraft] = useState<WorkDraft>(emptyWork);
  const [workImageFile, setWorkImageFile] = useState<File | null>(null);
  const [workImagePreview, setWorkImagePreview] = useState<string | null>(null);
  const [imageInputKey, setImageInputKey] = useState(0);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editingWorkId, setEditingWorkId] = useState<string | null>(null);
  const [loadingContent, setLoadingContent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!workImageFile) {
      setWorkImagePreview(null);
      return;
    }

    const previewUrl = URL.createObjectURL(workImageFile);
    setWorkImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [workImageFile]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    apiRequest<{ authenticated: boolean }>("auth/session")
      .then(({ authenticated: isAuthenticated }) => {
        if (active) setAuthenticated(isAuthenticated);
      })
      .catch((sessionError: unknown) => {
        if (active) setError(`Could not check the current sign-in: ${errorText(sessionError)}`);
      })
      .finally(() => {
        if (active) setSessionChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const reloadContent = async () => {
    const content = await apiRequest<{ works: WorkItem[]; contacts: ContactLink[] }>("content");
    setWorks(content.works);
    setContacts(content.contacts);
  };

  useEffect(() => {
    if (!authenticated) return;

    let active = true;
    setLoadingContent(true);
    reloadContent()
      .catch((loadError: unknown) => {
        if (active) setError(`Could not load editable content: ${errorText(loadError)}`);
      })
      .finally(() => {
        if (active) setLoadingContent(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated]);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await apiRequest("auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setAuthenticated(true);
      setPassword("");
    } catch (signInError: unknown) {
      setError(`Sign-in failed: ${errorText(signInError)}`);
    } finally {
      setSaving(false);
    }
  };

  const signOut = async () => {
    setSaving(true);
    setError("");
    try {
      await apiRequest("auth/logout", { method: "POST" });
      setAuthenticated(false);
      setWorks([]);
      setContacts([]);
      setSuccess("You have been signed out.");
    } catch (signOutError: unknown) {
      setError(`Sign-out failed: ${errorText(signOutError)}`);
    } finally {
      setSaving(false);
    }
  };

  const refreshAfterSave = async (message: string) => {
    setSuccess(message);
    await onContentUpdated();
    try {
      await reloadContent();
    } catch (refreshError: unknown) {
      setError(`Saved, but the admin list could not refresh: ${errorText(refreshError)}`);
    }
  };

  const saveContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = getSafeUrl(contactDraft.url.trim(), true);
    if (!contactDraft.platform.trim() || !contactDraft.label.trim() || !url) {
      setError("Enter a platform, label, and a valid https://, http://, tel:, or mailto: URL.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");
    const payload = {
      platform: contactDraft.platform.trim(),
      label: contactDraft.label.trim(),
      url,
    };

    try {
      const path = editingContactId ? `admin/contacts/${editingContactId}` : "admin/contacts";
      await apiRequest(path, {
        method: editingContactId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      setContactDraft(emptyContact);
      setEditingContactId(null);
      await refreshAfterSave("Contact link saved.");
    } catch (saveError: unknown) {
      setError(`Could not save this contact link: ${errorText(saveError)}`);
    } finally {
      setSaving(false);
    }
  };

  const saveWork = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const videoUrl = workDraft.video_url.trim();
    if (!workDraft.title.trim()) {
      setError("Enter a title for this work item.");
      return;
    }
    if (videoUrl && !getSafeUrl(videoUrl)) {
      setError("Enter a valid http:// or https:// video URL.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");
    let workDetailsSaved = false;
    let imageUploaded = !workImageFile;

    try {
      const payload = {
        title: workDraft.title.trim(),
        description: workDraft.description.trim(),
        video_url: videoUrl || null,
      };
      const path = editingWorkId ? `admin/works/${editingWorkId}` : "admin/works";
      const result = await apiRequest<{ work: WorkItem }>(path, {
        method: editingWorkId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      workDetailsSaved = true;
      const savedWorkId = editingWorkId || result.work.id;
      setEditingWorkId(savedWorkId);
      if (workImageFile) {
        const formData = new FormData();
        formData.append("image", workImageFile);
        setUploadingImage(true);
        await apiRequest(`admin/works/${savedWorkId}/image`, {
          method: "POST",
          body: formData,
        });
        setUploadingImage(false);
        imageUploaded = true;
      }
      setWorkDraft(emptyWork);
      setEditingWorkId(null);
      setWorkImageFile(null);
      setImageInputKey((key) => key + 1);
      await refreshAfterSave("Work item saved.");
    } catch (saveError: unknown) {
      const message = errorText(saveError);
      setError(
        !workDetailsSaved
          ? `Could not save this work item: ${message}`
          : !imageUploaded
            ? `Work details saved, but the image could not be uploaded: ${message}`
            : `Work saved, but the portfolio could not refresh: ${message}`,
      );
    } finally {
      setUploadingImage(false);
      setSaving(false);
    }
  };

  const deleteContact = async (contact: ContactLink) => {
    if (!window.confirm(`Delete the ${contact.platform} link?`)) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await apiRequest(`admin/contacts/${contact.id}`, { method: "DELETE" });
      await refreshAfterSave("Contact link deleted.");
    } catch (deleteError: unknown) {
      setError(`Could not delete this contact link: ${errorText(deleteError)}`);
    } finally {
      setSaving(false);
    }
  };

  const deleteWork = async (work: WorkItem) => {
    if (!window.confirm(`Delete "${work.title}"?`)) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await apiRequest(`admin/works/${work.id}`, { method: "DELETE" });
      await refreshAfterSave("Work item deleted.");
    } catch (deleteError: unknown) {
      setError(`Could not delete this work item: ${errorText(deleteError)}`);
    } finally {
      setSaving(false);
    }
  };

  const beginEditContact = (contact: ContactLink) => {
    setEditingContactId(contact.id);
    setContactDraft({ platform: contact.platform, label: contact.label, url: contact.url });
    setActiveTab("contacts");
    setError("");
    setSuccess("");
  };

  const beginEditWork = (work: WorkItem) => {
    setEditingWorkId(work.id);
    setWorkImageFile(null);
    setImageInputKey((key) => key + 1);
    setWorkDraft({
      title: work.title,
      description: work.description,
      video_url: work.video_url ?? "",
    });
    setActiveTab("work");
    setError("");
    setSuccess("");
  };

  const selectWorkImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    if (!file) {
      setWorkImageFile(null);
      return;
    }
    if (!supportedImageTypes.has(file.type)) {
      setError("Choose a JPEG, PNG, WebP, or GIF image.");
      setWorkImageFile(null);
      setImageInputKey((key) => key + 1);
      return;
    }
    if (file.size > maxWorkImageSize) {
      setError("Choose an image no larger than 4 MB.");
      setWorkImageFile(null);
      setImageInputKey((key) => key + 1);
      return;
    }
    setError("");
    setWorkImageFile(file);
  };

  const editingWork = works.find((work) => work.id === editingWorkId);
  const visibleWorkImage = workImagePreview || editingWork?.image_url;

  const panelContent = !sessionChecked ? (
    <p className="admin-waiting">Checking sign-in…</p>
  ) : !authenticated ? (
    <form className="admin-form" onSubmit={signIn}>
      <p className="admin-kicker">SECURE SIGN-IN</p>
      <h2>Admin panel</h2>
      <label>
        Admin password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <button className="admin-primary" type="submit" disabled={saving}>
        {saving ? "Signing in…" : "SIGN IN"}
      </button>
    </form>
  ) : (
    <div className="admin-dashboard">
      <div className="admin-dashboard-heading">
        <div>
          <p className="admin-kicker">CONTENT MANAGEMENT</p>
          <h2>Admin panel</h2>
        </div>
        <button className="admin-secondary" type="button" onClick={signOut} disabled={saving}>SIGN OUT</button>
      </div>
      <div className="admin-tabs" role="tablist" aria-label="Manage portfolio content">
        <button type="button" role="tab" aria-selected={activeTab === "work"} onClick={() => setActiveTab("work")}>WORK</button>
        <button type="button" role="tab" aria-selected={activeTab === "contacts"} onClick={() => setActiveTab("contacts")}>FOOTER CONTACTS</button>
      </div>
      {loadingContent ? <p className="admin-waiting">Loading saved content…</p> : activeTab === "work" ? (
        <div className="admin-editor">
          <form className="admin-form" onSubmit={saveWork}>
            <h3>{editingWorkId ? "Edit work item" : "Add work item"}</h3>
            <label>
              Title
              <input required maxLength={100} value={workDraft.title} onChange={(event) => setWorkDraft({ ...workDraft, title: event.target.value })} />
            </label>
            <label>
              Description
              <textarea rows={3} maxLength={500} value={workDraft.description} onChange={(event) => setWorkDraft({ ...workDraft, description: event.target.value })} />
            </label>
            <label>
              Video URL (optional)
              <input type="url" placeholder="https://…" value={workDraft.video_url} onChange={(event) => setWorkDraft({ ...workDraft, video_url: event.target.value })} />
            </label>
            <label>
              Work image (optional, max 4 MB)
              <input
                key={imageInputKey}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={selectWorkImage}
              />
            </label>
            {visibleWorkImage && (
              <img
                className="admin-work-image-preview"
                src={visibleWorkImage}
                alt={`${workDraft.title || "Work"} preview`}
              />
            )}
            <div className="admin-form-actions">
              <button className="admin-primary" type="submit" disabled={saving}>{saving ? "SAVING…" : editingWorkId ? "UPDATE WORK" : "ADD WORK"}</button>
              {editingWorkId && <button className="admin-secondary" type="button" onClick={() => { setEditingWorkId(null); setWorkDraft(emptyWork); setWorkImageFile(null); setImageInputKey((key) => key + 1); }}>CANCEL</button>}
            </div>
            {uploadingImage && (
              <div className="admin-upload-progress" role="status" aria-live="polite">
                <span>UPLOADING IMAGE…</span>
                <div
                  className="admin-upload-progress-track"
                  role="progressbar"
                  aria-label="Image upload in progress"
                  aria-valuetext="Uploading"
                >
                  <span className="admin-upload-progress-bar" />
                </div>
              </div>
            )}
          </form>
          <div className="admin-list" aria-label="Saved work items">
            {works.map((work) => (
              <article className="admin-list-item" key={work.id}>
                <div className="admin-work-summary">
                  {work.image_url && <img className="admin-work-image-thumbnail" src={work.image_url} alt="" />}
                  <div><strong>{work.title}</strong><p>{work.video_url || "No video URL set"}</p></div>
                </div>
                <div className="admin-item-actions">
                  <button type="button" onClick={() => beginEditWork(work)}>EDIT</button>
                  <button type="button" onClick={() => deleteWork(work)} disabled={saving}>DELETE</button>
                </div>
              </article>
            ))}
            {!works.length && <p className="admin-empty">No work items yet. Add one above.</p>}
          </div>
        </div>
      ) : (
        <div className="admin-editor">
          <form className="admin-form" onSubmit={saveContact}>
            <h3>{editingContactId ? "Edit footer link" : "Add footer link"}</h3>
            <label>
              Platform
              <input required maxLength={40} placeholder="Instagram, X, WhatsApp…" value={contactDraft.platform} onChange={(event) => setContactDraft({ ...contactDraft, platform: event.target.value })} />
            </label>
            <label>
              Link label
              <input required maxLength={80} placeholder="Follow Kaiina" value={contactDraft.label} onChange={(event) => setContactDraft({ ...contactDraft, label: event.target.value })} />
            </label>
            <label>
              URL
              <input type="text" required maxLength={500} placeholder="https://… or tel:…" value={contactDraft.url} onChange={(event) => setContactDraft({ ...contactDraft, url: event.target.value })} />
            </label>
            <div className="admin-form-actions">
              <button className="admin-primary" type="submit" disabled={saving}>{saving ? "SAVING…" : editingContactId ? "UPDATE LINK" : "ADD LINK"}</button>
              {editingContactId && <button className="admin-secondary" type="button" onClick={() => { setEditingContactId(null); setContactDraft(emptyContact); }}>CANCEL</button>}
            </div>
          </form>
          <div className="admin-list" aria-label="Saved footer links">
            {contacts.map((contact) => (
              <article className="admin-list-item" key={contact.id}>
                <div><strong>{contact.platform}</strong><p>{contact.label} · {contact.url}</p></div>
                <div className="admin-item-actions">
                  <button type="button" onClick={() => beginEditContact(contact)}>EDIT</button>
                  <button type="button" onClick={() => deleteContact(contact)} disabled={saving}>DELETE</button>
                </div>
              </article>
            ))}
            {!contacts.length && <p className="admin-empty">No footer links yet. Add WhatsApp or a social profile above.</p>}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="admin-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="admin-panel" role="dialog" aria-modal="true" aria-labelledby="admin-panel-title">
        <div className="admin-panel-top">
          <span id="admin-panel-title">KAIINA / ADMIN</span>
          <button className="admin-close" type="button" onClick={onClose} aria-label="Close admin panel" autoFocus>×</button>
        </div>
        {(error || success) && (
          <p className={error ? "admin-message admin-message--error" : "admin-message admin-message--success"} role={error ? "alert" : "status"}>
            {error || success}
          </p>
        )}
        {panelContent}
      </section>
    </div>
  );
}

export default MongoAdminPanel;
