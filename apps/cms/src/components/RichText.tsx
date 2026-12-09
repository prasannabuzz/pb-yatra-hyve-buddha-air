import { useEffect, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  Rows3,
  Table,
  Trash2,
  Undo2,
  Unlink,
  Columns3,
} from 'lucide-react';
import { MediaPicker } from './MediaPicker';
import { cx } from './ui';

function ToolBtn({ on, active, label, children, disabled }: { on: () => void; active?: boolean; label: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={on}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cx('flex h-8 w-8 items-center justify-center rounded-md text-ink-soft transition-colors disabled:opacity-30', active ? 'bg-brand-100 text-brand-800' : 'hover:bg-mist hover:text-ink')}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      p: e.isActive('paragraph'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      ul: e.isActive('bulletList'),
      ol: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      table: e.isActive('table'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link address (https://…, /page, mailto: or tel:)', prev ?? 'https://');
    if (url === null) return;
    if (!url.trim()) return c().extendMarkRange('link').unsetLink().run();
    if (!/^(https:\/\/|\/(?!\/)|mailto:|tel:)/i.test(url.trim())) return window.alert('Use https://, a site path starting with /, mailto: or tel:');
    c().extendMarkRange('link').setLink({ href: url.trim(), target: /^https:/i.test(url) ? '_blank' : null }).run();
  };
  const sep = <span className="mx-1 h-5 w-px bg-line" />;
  return (
    <div className="sticky top-16 z-10 flex flex-wrap items-center gap-0.5 rounded-t-xl border-b border-line bg-white/95 px-2 py-1.5 backdrop-blur">
      <ToolBtn label="Paragraph" active={s.p} on={() => c().setParagraph().run()}><Pilcrow className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Heading" active={s.h2} on={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Sub-heading" active={s.h3} on={() => c().toggleHeading({ level: 3 }).run()}><Heading3 className="h-4 w-4" /></ToolBtn>
      {sep}
      <ToolBtn label="Bold" active={s.bold} on={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Italic" active={s.italic} on={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Link" active={s.link} on={setLink}><Link2 className="h-4 w-4" /></ToolBtn>
      {s.link && <ToolBtn label="Remove link" on={() => c().unsetLink().run()}><Unlink className="h-4 w-4" /></ToolBtn>}
      {sep}
      <ToolBtn label="Bulleted list" active={s.ul} on={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Numbered list" active={s.ol} on={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Quote" active={s.quote} on={() => c().toggleBlockquote().run()}><Quote className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Divider" on={() => c().setHorizontalRule().run()}><Minus className="h-4 w-4" /></ToolBtn>
      {sep}
      <ToolBtn label="Image" on={onImage}><ImagePlus className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Table" active={s.table} on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table className="h-4 w-4" /></ToolBtn>
      {s.table && (
        <>
          <ToolBtn label="Add row" on={() => c().addRowAfter().run()}><Rows3 className="h-4 w-4" /></ToolBtn>
          <ToolBtn label="Add column" on={() => c().addColumnAfter().run()}><Columns3 className="h-4 w-4" /></ToolBtn>
          <ToolBtn label="Delete table" on={() => c().deleteTable().run()}><Trash2 className="h-4 w-4" /></ToolBtn>
        </>
      )}
      <span className="ml-auto" />
      <ToolBtn label="Undo" disabled={!s.undo} on={() => c().undo().run()}><Undo2 className="h-4 w-4" /></ToolBtn>
      <ToolBtn label="Redo" disabled={!s.redo} on={() => c().redo().run()}><Redo2 className="h-4 w-4" /></ToolBtn>
    </div>
  );
}

/** WYSIWYG editor. Output is HTML; the API sanitises it again on save and publish. */
export function RichText({ value, onChange, placeholder = 'Start writing…', disabled }: { value: string; onChange: (html: string) => void; placeholder?: string; disabled?: boolean }) {
  const [picking, setPicking] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: true, protocols: ['mailto', 'tel'] }, codeBlock: false, underline: false }),
      Image.configure({ inline: false }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder }),
    ],
    content: value || '',
    editable: !disabled,
    editorProps: { attributes: { class: 'prose-cms tiptap px-4 py-4' } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
    immediatelyRender: true,
  });
  // External value changes (version restore, reload) replace the document.
  useEffect(() => {
    if (editor && value !== editor.getHTML() && !(value === '' && editor.isEmpty)) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value, editor]);
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [disabled, editor]);
  if (!editor) return null;
  return (
    <div className={cx('rounded-xl border border-line-strong bg-white focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-100', disabled && 'opacity-70')}>
      {!disabled && <Toolbar editor={editor} onImage={() => setPicking(true)} />}
      <EditorContent editor={editor} />
      <MediaPicker
        open={picking}
        folder="articles"
        onClose={() => setPicking(false)}
        onPick={(m) => {
          editor.chain().focus().setImage({ src: m.url, alt: m.alt }).run();
          setPicking(false);
        }}
      />
    </div>
  );
}
