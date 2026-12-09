import { useEffect, useState } from 'react';
import { Archive, CalendarClock, CheckCircle2, Eye, History, Loader2, RotateCcw, Send, Trash2, Undo2, UploadCloud, XCircle, EyeOff } from 'lucide-react';
import { ApiError, del, dt, get, post, previewUrl, toLocalInput, fromLocalInput, type Entry } from '../api';
import { useCms } from '../context';
import { Btn, Field, Input, LiveBadge, Modal, Notice, Panel, StatusBadge, Textarea } from './ui';

const ACTION_LABEL: Record<string, string> = {
  CREATE: 'Created',
  SAVE: 'Saved',
  SUBMIT: 'Submitted for review',
  APPROVE: 'Approved',
  REJECT: 'Sent back',
  PUBLISH: 'Published',
  SCHEDULE: 'Scheduled',
  UNPUBLISH: 'Unpublished',
  ARCHIVE: 'Archived',
  RESTORE: 'Restored',
};

/**
 * Status, next steps and publishing controls for one entry. `beforeAction`
 * saves unsaved edits first so the action applies to what the user sees.
 */
export function WorkflowPanel({ entry, onChange, beforeAction, dirty, previewPath, onDeleted, singleton }: { entry: Entry; onChange: (e: Entry) => void; beforeAction: () => Promise<Entry | null>; dirty: boolean; previewPath: string; onDeleted?: () => void; singleton?: boolean }) {
  const { cap, toast } = useCms();
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'reject' | 'schedule' | 'submit' | 'delete'>(null);
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 3600_000).toISOString()));
  const [requireApproval, setRequireApproval] = useState(true);
  useEffect(() => {
    get('/settings').then((r) => setRequireApproval(r.settings.requireApproval)).catch(() => undefined);
  }, []);

  const run = async (action: string, body: object = {}) => {
    setBusy(action);
    try {
      const saved = await beforeAction();
      const id = (saved ?? entry).id;
      const r = await post<{ entry: Entry }>(`/entries/${id}/${action}`, body);
      onChange(r.entry);
      toast(
        {
          submit: 'Submitted for review',
          approve: 'Approved — ready to publish',
          reject: 'Sent back to the author',
          publish: 'Published — live on the site now',
          schedule: `Scheduled for ${dt(r.entry.scheduledAt)}`,
          unpublish: 'Unpublished — removed from the site',
          archive: 'Archived',
        }[action] ?? 'Done',
      );
      setDialog(null);
      setNote('');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error');
    } finally {
      setBusy(null);
    }
  };

  const preview = async () => {
    setBusy('preview');
    try {
      await beforeAction();
      window.open(await previewUrl(previewPath), '_blank', 'noopener');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Preview failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const s = entry.status;
  const canPublish = cap('publish') && (!requireApproval || s === 'APPROVED' || cap('approve'));
  const isLive = !!entry.publishedData;
  const showPublish = s !== 'ARCHIVED' && s !== 'SCHEDULED' && (s !== 'PUBLISHED' || entry.hasUnpublishedChanges || dirty);

  const nextStep =
    s === 'DRAFT'
      ? cap('publish') && (cap('approve') || !requireApproval)
        ? 'Publish when ready, or schedule it.'
        : 'Submit for review when ready. A reviewer will approve and publish it.'
      : s === 'IN_REVIEW'
        ? cap('approve')
          ? 'Review the content, then approve or send it back.'
          : 'Waiting for a reviewer.'
        : s === 'APPROVED'
          ? cap('publish')
            ? 'Approved. Publish now or schedule it.'
            : 'Approved. Waiting for a publisher.'
          : s === 'SCHEDULED'
            ? `Goes live ${dt(entry.scheduledAt)}.`
            : s === 'ARCHIVED'
              ? 'Archived content is hidden from the site. Restore it to edit.'
              : entry.hasUnpublishedChanges
                ? 'Live, with saved changes that are not published yet.'
                : 'Live on the site.';

  return (
    <Panel title="Publishing">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={s} />
          <LiveBadge state={entry.liveState} changes={entry.hasUnpublishedChanges} />
        </div>
        <p className="text-sm text-ink-soft">{nextStep}</p>
        {entry.reviewNote && (
          <Notice tone={s === 'DRAFT' ? 'warning' : 'info'}>
            <b>Reviewer note:</b> {entry.reviewNote}
          </Notice>
        )}
        {dirty && <Notice tone="warning">You have unsaved changes. They’ll be saved before any action.</Notice>}

        <div className="grid gap-2">
          <Btn variant="secondary" onClick={preview} loading={busy === 'preview'}>
            <Eye className="h-4 w-4" /> Preview on site
          </Btn>
          {(s === 'DRAFT' || (s === 'PUBLISHED' && dirty)) && !(cap('publish') && (cap('approve') || !requireApproval)) && (
            <Btn onClick={() => setDialog('submit')} disabled={!entry.canEdit}>
              <Send className="h-4 w-4" /> Submit for review
            </Btn>
          )}
          {s === 'IN_REVIEW' && cap('approve') && (
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => run('approve')} loading={busy === 'approve'}>
                <CheckCircle2 className="h-4 w-4" /> Approve
              </Btn>
              <Btn variant="secondary" onClick={() => setDialog('reject')}>
                <XCircle className="h-4 w-4" /> Send back
              </Btn>
            </div>
          )}
          {s === 'APPROVED' && cap('approve') && (
            <Btn variant="ghost" onClick={() => setDialog('reject')}>
              <Undo2 className="h-4 w-4" /> Send back to author
            </Btn>
          )}
          {showPublish && canPublish && (
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Btn onClick={() => run('publish')} loading={busy === 'publish'}>
                <UploadCloud className="h-4 w-4" /> {isLive ? 'Publish changes' : 'Publish now'}
              </Btn>
              {!singleton && (
                <Btn variant="secondary" onClick={() => setDialog('schedule')} aria-label="Schedule publication" title="Schedule">
                  <CalendarClock className="h-4 w-4" />
                </Btn>
              )}
            </div>
          )}
          {s === 'SCHEDULED' && cap('publish') && (
            <Btn variant="secondary" onClick={() => run('unpublish')} loading={busy === 'unpublish'}>
              <XCircle className="h-4 w-4" /> Cancel schedule
            </Btn>
          )}
          {isLive && !singleton && cap('publish') && (
            <Btn variant="secondary" onClick={() => run('unpublish')} loading={busy === 'unpublish'}>
              <EyeOff className="h-4 w-4" /> Unpublish
            </Btn>
          )}
          {!singleton && s !== 'ARCHIVED' && (isLive || s === 'SCHEDULED' ? cap('publish') : entry.canEdit) && (
            <Btn variant="ghost" onClick={() => run('archive')} loading={busy === 'archive'}>
              <Archive className="h-4 w-4" /> Archive
            </Btn>
          )}
          {s === 'ARCHIVED' && entry.canEdit && (
            <Btn
              variant="secondary"
              loading={busy === 'restore'}
              onClick={async () => {
                setBusy('restore');
                try {
                  onChange((await post<{ entry: Entry }>(`/entries/${entry.id}/restore`)).entry);
                  toast('Restored as a draft');
                } catch (e) {
                  toast(e instanceof ApiError ? e.message : 'Restore failed', 'error');
                } finally {
                  setBusy(null);
                }
              }}
            >
              <RotateCcw className="h-4 w-4" /> Restore as draft
            </Btn>
          )}
          {!singleton && entry.canEdit && (!isLive || cap('publish')) && (
            <Btn variant="danger" onClick={() => setDialog('delete')}>
              <Trash2 className="h-4 w-4" /> Delete
            </Btn>
          )}
        </div>

        <dl className="space-y-1 border-t border-line pt-3 text-xs text-ink-soft">
          <div className="flex justify-between gap-2"><dt>Last saved</dt><dd className="text-right text-ink">{dt(entry.updatedAt)}{entry.updatedByName ? ` · ${entry.updatedByName}` : ''}</dd></div>
          <div className="flex justify-between gap-2"><dt>Published</dt><dd className="text-right text-ink">{dt(entry.publishedAt)}</dd></div>
          {entry.createdByName && <div className="flex justify-between gap-2"><dt>Created by</dt><dd className="text-ink">{entry.createdByName}</dd></div>}
          <div className="flex justify-between gap-2"><dt>Version</dt><dd className="text-ink">{entry.version}</dd></div>
        </dl>
      </div>

      <Modal
        open={dialog === 'reject' || dialog === 'submit'}
        onClose={() => setDialog(null)}
        title={dialog === 'reject' ? 'Send back to author' : 'Submit for review'}
        footer={
          <>
            <Btn variant="secondary" onClick={() => setDialog(null)}>Cancel</Btn>
            <Btn onClick={() => run(dialog === 'reject' ? 'reject' : 'submit', { note: note || undefined })} loading={busy === 'reject' || busy === 'submit'} disabled={dialog === 'reject' && !note.trim()}>
              {dialog === 'reject' ? 'Send back' : 'Submit'}
            </Btn>
          </>
        }
      >
        <Field label={dialog === 'reject' ? 'What should change?' : 'Note for the reviewer (optional)'} required={dialog === 'reject'}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
      </Modal>

      <Modal
        open={dialog === 'schedule'}
        onClose={() => setDialog(null)}
        title="Schedule publication"
        footer={
          <>
            <Btn variant="secondary" onClick={() => setDialog(null)}>Cancel</Btn>
            <Btn onClick={() => run('schedule', { scheduledAt: fromLocalInput(when) })} loading={busy === 'schedule'}>
              <CalendarClock className="h-4 w-4" /> Schedule
            </Btn>
          </>
        }
      >
        <Field label="Go live at" hint={`Your time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Editing the content later cancels the schedule.`}>
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} min={toLocalInput(new Date().toISOString())} />
        </Field>
      </Modal>

      <Modal
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title="Delete this content?"
        footer={
          <>
            <Btn variant="secondary" onClick={() => setDialog(null)}>Cancel</Btn>
            <Btn
              variant="danger"
              loading={busy === 'delete'}
              onClick={async () => {
                setBusy('delete');
                try {
                  await del(`/entries/${entry.id}`);
                  toast('Deleted');
                  onDeleted?.();
                } catch (e) {
                  toast(e instanceof ApiError ? e.message : 'Delete failed', 'error');
                } finally {
                  setBusy(null);
                }
              }}
            >
              Delete
            </Btn>
          </>
        }
      >
        <p className="text-sm text-ink-soft">“{entry.title}” will be removed from the CMS{isLive ? ' and from the live site' : ''}. Its history is kept in the activity log. Archive it instead if you might need it again.</p>
      </Modal>
    </Panel>
  );
}

export function VersionHistory({ entry, onRestored }: { entry: Entry; onRestored: (e: Entry) => void }) {
  const { toast } = useCms();
  const [versions, setVersions] = useState<any[] | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    get(`/entries/${entry.id}/versions`).then((r) => setVersions(r.versions)).catch(() => setVersions([]));
  }, [entry.id, entry.version]);
  return (
    <Panel title={<span className="flex items-center gap-1.5"><History className="h-4 w-4 text-ink-faint" /> History</span>} flush>
      {!versions ? (
        <div className="flex justify-center p-4"><Loader2 className="h-4 w-4 animate-spin text-ink-faint" /></div>
      ) : (
        <ol className="max-h-80 divide-y divide-line overflow-y-auto">
          {versions.map((v) => (
            <li key={v.id}>
              <button onClick={() => setView(v)} className="w-full px-4 py-2.5 text-left hover:bg-mist">
                <p className="text-sm font-semibold text-ink">{ACTION_LABEL[v.action] ?? v.action}</p>
                <p className="text-xs text-ink-faint">{dt(v.createdAt)} · {v.actorName ?? 'System'}</p>
                {v.note && <p className="mt-0.5 line-clamp-2 text-xs italic text-ink-soft">“{v.note}”</p>}
              </button>
            </li>
          ))}
        </ol>
      )}
      <Modal
        open={!!view}
        onClose={() => setView(null)}
        wide
        title={view ? `${ACTION_LABEL[view.action] ?? view.action} · ${dt(view.createdAt)}` : ''}
        footer={
          entry.canEdit && (
            <Btn
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await post<{ entry: Entry }>(`/entries/${entry.id}/restore`, { versionId: view.id });
                  onRestored(r.entry);
                  toast('This version is now your working draft');
                  setView(null);
                } catch (e) {
                  toast(e instanceof ApiError ? e.message : 'Restore failed', 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RotateCcw className="h-4 w-4" /> Restore this version as a draft
            </Btn>
          )
        }
      >
        {view && (
          <div className="space-y-3">
            <p className="text-sm"><b>Title:</b> {view.title}{view.slug ? ` · /${view.slug}` : ''}</p>
            <pre className="max-h-[55vh] overflow-auto rounded-lg bg-ink p-3 font-mono text-[11px] leading-relaxed text-emerald-100">{JSON.stringify(view.data, null, 2)}</pre>
          </div>
        )}
      </Modal>
    </Panel>
  );
}
