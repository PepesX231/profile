"use client";
// UI kit stub: only the trigger button. The real upload form is not part of this kit.
export function SubmitProjectPanel({ triggerClassName, triggerLabel }: { onDone?: () => void; triggerClassName?: string; triggerLabel?: string; href?: string }) {
  return <button type="button" className={triggerClassName} onClick={() => window.alert("ตัวอย่างเท่านั้น: ฟอร์มอัปโหลดจริงไม่อยู่ในชุดนี้")}>{triggerLabel || "+ อัปโหลดผลงาน"}</button>;
}
