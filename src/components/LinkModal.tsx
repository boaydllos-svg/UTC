import { useState } from 'react';
import { Field, Input, Modal } from './ui';

/** 新建 / 编辑一条连线：填写关系类型（可选备注），可删除。 */
export function LinkModal({
  title,
  description,
  presets,
  initialType = '',
  initialNote,
  onSubmit,
  onDelete,
  onClose,
}: {
  title: string;
  description?: string;
  presets: string[];
  initialType?: string;
  /** 传 undefined 表示该类连线没有备注字段 */
  initialNote?: string;
  onSubmit: (type: string, note: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [type, setType] = useState(initialType);
  const [note, setNote] = useState(initialNote ?? '');
  const submit = () => onSubmit(type.trim(), note.trim());
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={440}
      footer={
        <>
          {onDelete && (
            <button className="btn btn-danger-ghost" onClick={onDelete}>
              删除连线
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={submit}>
            保存
          </button>
        </>
      }
    >
      {description && <p className="muted link-modal-desc">{description}</p>}
      <Field label="关系类型">
        <Input
          autoFocus
          list="link-presets"
          value={type}
          placeholder="输入或从预设中选择"
          onChange={(e) => setType(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <datalist id="link-presets">
          {presets.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </Field>
      <div className="chip-row">
        {presets.map((p) => (
          <button key={p} className={`pill${type === p ? ' is-active' : ''}`} onClick={() => setType(p)}>
            {p}
          </button>
        ))}
      </div>
      {initialNote !== undefined && (
        <Field label="备注">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}
