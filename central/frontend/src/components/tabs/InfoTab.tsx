import { Plug } from "lucide-react";
import { Card, useToast } from "../ui";
import { GRADING_MODE_LABEL, faDate, faDateTime, faNumber } from "../../lib/fa";
import { useUpdateSchool } from "../../lib/queries";
import type { SchoolDetail } from "../../lib/types";
import { SchoolForm, schoolToInput } from "../SchoolForm";

const Row = ({ k, v, ltr }: { k: string; v: string; ltr?: boolean }) => <div className="flex flex-wrap justify-between gap-2 border-b border-line/60 py-2 text-sm"><dt className="text-mist">{k}</dt><dd className={`font-bold text-navy ${ltr ? "ltr" : ""}`}>{v}</dd></div>;

export function InfoTab({ school }: { school: SchoolDetail }) {
  const update = useUpdateSchool(school.id);
  const toast = useToast();
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <Card>
        <SchoolForm key={school.updatedAt} initial={schoolToInput(school)} submitLabel="ذخیرهٔ تغییرات" onSubmit={async (v) => { await update.mutateAsync(v); toast("اطلاعات مدرسه ذخیره شد"); }} />
      </Card>
      <Card className="h-fit">
        <h2 className="mb-2 flex items-center gap-2 text-base font-extrabold text-navy"><Plug className="h-5 w-5 text-lagoon-dark" aria-hidden />نصب مدرسه</h2>
        <p className="mb-3 text-xs text-mist">این بخش فقط خواندنی است و بعد از اتصال نصب مدرسه به مرکز (مرحلهٔ بعد) پر می‌شود.</p>
        <dl>
          <Row k="شناسهٔ نصب" v={school.installationId ?? "هنوز متصل نشده"} ltr={!!school.installationId} />
          <Row k="نسخهٔ محصول" v={school.productVersion ?? "—"} ltr />
          <Row k="نسخهٔ دیتابیس" v={school.schemaVersion ?? "—"} ltr />
          <Row k="آخرین گزارش" v={faDateTime(school.lastReportAt)} />
          <Row k="حالت ارزشیابی" v={school.gradingMode ? GRADING_MODE_LABEL[school.gradingMode] + ((school.gradingMode === "AUTO" || school.gradingMode === "DESCRIPTIVE") && school.descriptiveMaxGrade != null ? ` (تا پایهٔ ${faNumber(school.descriptiveMaxGrade)})` : "") : "خودکار"} />
          <Row k="تاریخ ثبت" v={faDate(school.createdAt)} />
          <Row k="آخرین ویرایش" v={faDateTime(school.updatedAt)} />
        </dl>
      </Card>
    </div>
  );
}
