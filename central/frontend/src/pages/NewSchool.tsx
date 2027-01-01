import { useNavigate } from "react-router-dom";
import { SchoolForm, emptySchool } from "../components/SchoolForm";
import { Card, PageTitle, useToast } from "../components/ui";
import { useCreateSchool } from "../lib/queries";

export default function NewSchool() {
  const nav = useNavigate();
  const toast = useToast();
  const create = useCreateSchool();
  return (
    <>
      <PageTitle title="ثبت مدرسهٔ جدید" subtitle="ثبت مدرسه فقط اطلاعات مدیریتی آن را در پنل مرکزی نگه می‌دارد؛ دیتابیس یا نصب مدرسه ساخته نمی‌شود." />
      <Card>
        <SchoolForm initial={emptySchool} submitLabel="ثبت مدرسه" onCancel={() => nav("/schools")}
          onSubmit={async (v) => { const s = await create.mutateAsync(v); toast("مدرسه ثبت شد"); nav(`/schools/${s.id}`); }} />
      </Card>
    </>
  );
}
