import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import { formatDateDisplay } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { getJobcardDetail } from "@/server/jobcards";
import { PageHeader } from "@/components/ui/page-header";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { JobcardDetailActions } from "./actions-client";

export const metadata = { title: "Job Card View" };

export default async function JobcardDetailPage({
  params,
}: {
  params: Promise<{ orderNo: string }>;
}) {
  await requirePageSession();
  const { orderNo } = await params;
  const orderId = Number(orderNo);
  if (!Number.isInteger(orderId) || orderId <= 0) notFound();

  const db = await getDb();
  const card = await getJobcardDetail(db, orderId);
  if (!card) notFound();

  return (
    <div className="print-sheet">
      <PageHeader
        title={`Job Card #${card.orderId}`}
        subtitle={`${card.customerName || "Customer"} · ${card.vehicle || "Vehicle"} ${
          card.reg ? `(${card.reg})` : ""
        }`}
        actions={
          <>
            <Link href="/job-cards" className="kac-btn kac-btn-secondary kac-btn-sm">
              <ArrowLeft className="h-4 w-4" />
              Back to List
            </Link>
            <JobcardDetailActions orderId={card.orderId} />
          </>
        }
      />

      <div className="kac-sheet p-6 space-y-6">
        <PrintLetterhead
          documentTitle="Job Card"
          subtitle={`Order #${card.orderId} · Date: ${formatDateDisplay(card.orderDate)}`}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <dl className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            <MetaRow label="Order No" value={`#${card.orderId}`} mono />
            <MetaRow label="Date" value={formatDateDisplay(card.orderDate)} />
            <MetaRow label="Customer Name" value={card.customerName} />
            <MetaRow label="Address" value={card.customerAddress} />
            <MetaRow label="Phone" value={card.customerPhone} mono />
          </dl>
          <dl className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            <MetaRow label="Chassis No" value={card.chassis} mono />
            <MetaRow label="Vehicle Name" value={card.vehicle} />
            <MetaRow label="Model Year" value={card.modelYear} mono />
            <MetaRow label="Model" value={card.model} />
            <MetaRow label="Engine No" value={card.engine} mono />
            <MetaRow label="Vehicle Reg" value={card.reg} mono />
          </dl>
        </div>

        <section>
          <h3 className="text-sm font-bold mb-2">1. Customer Request as per Own Words</h3>
          <div className="overflow-x-auto">
            <table className="kac-table border" style={{ borderColor: "var(--border-subtle)" }}>
              <thead>
                <tr>
                  <th className="w-14 text-center">SL</th>
                  <th>Customer Request</th>
                  <th className="w-40">Category</th>
                  <th className="w-36 text-right">Labor Charge</th>
                </tr>
              </thead>
              <tbody>
                {card.requests.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-4 text-xs" style={{ color: "var(--fg-muted)" }}>
                      No customer request entries.
                    </td>
                  </tr>
                ) : (
                  card.requests.map((r, i) => (
                    <tr key={i}>
                      <td className="text-center font-mono text-xs">{r.slNo}</td>
                      <td>{r.request || "—"}</td>
                      <td>{r.category || "—"}</td>
                      <td className="text-right num font-medium">{r.charge ? formatTaka(r.charge) : "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="text-right">
                    Total Labor Charge
                  </td>
                  <td className="text-right num">{formatTaka(card.laborTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section>
          <h3 className="text-sm font-bold mb-2">2. After Diagnosis and Inspection</h3>
          <div className="overflow-x-auto">
            <table className="kac-table border" style={{ borderColor: "var(--border-subtle)" }}>
              <thead>
                <tr>
                  <th className="w-14 text-center">SL</th>
                  <th>After Diagnosis and Inspection</th>
                  <th className="w-40">Reference By</th>
                  <th className="w-40">Diagnosed By</th>
                </tr>
              </thead>
              <tbody>
                {card.diagnoses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-4 text-xs" style={{ color: "var(--fg-muted)" }}>
                      No diagnosis notes recorded.
                    </td>
                  </tr>
                ) : (
                  card.diagnoses.map((d, i) => (
                    <tr key={i}>
                      <td className="text-center font-mono text-xs">{d.slNo}</td>
                      <td>{d.diagnosisDetail || "—"}</td>
                      <td>{d.refBy || <span className="no-print">—</span>}</td>
                      <td>{d.diagnosedBy || <span className="no-print">—</span>}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-3 gap-8 pt-10 text-center text-xs font-semibold">
            <div className="border-t pt-1.5" style={{ borderColor: "var(--border-strong)" }}>
              Reference By
            </div>
            <div className="border-t pt-1.5" style={{ borderColor: "var(--border-strong)" }}>
              Diagnosis By
            </div>
            <div className="border-t pt-1.5" style={{ borderColor: "var(--border-strong)" }}>
              Driver&apos;s / Owner&apos;s Signature
            </div>
          </div>
        </section>

        <section>
          <h3 className="text-sm font-bold mb-2">3. Issue From Store &amp; Demand From Workshop</h3>
          <div className="overflow-x-auto">
            <table className="kac-table border" style={{ borderColor: "var(--border-subtle)" }}>
              <thead>
                <tr>
                  <th colSpan={4} className="text-center border-r" style={{ borderColor: "var(--border-strong)" }}>
                    Issue From Store
                  </th>
                  <th colSpan={3} className="text-center">
                    Demand From Workshop
                  </th>
                </tr>
                <tr>
                  <th className="w-12 text-center">SL</th>
                  <th>Description of Materials</th>
                  <th className="w-20">Qty</th>
                  <th className="w-24 text-right border-r" style={{ borderColor: "var(--border-strong)" }}>
                    Price
                  </th>
                  <th>Requisition Materials</th>
                  <th className="w-20">Qty</th>
                  <th className="w-28">Signature</th>
                </tr>
              </thead>
              <tbody>
                {card.materials.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-4 text-xs" style={{ color: "var(--fg-muted)" }}>
                      No material issues or requisitions recorded.
                    </td>
                  </tr>
                ) : (
                  card.materials.map((m, i) => (
                    <tr key={i}>
                      <td className="text-center font-mono text-xs">{m.slNo}</td>
                      <td>{m.materialDescription || "—"}</td>
                      <td className="num">{m.materialQty || "—"}</td>
                      <td className="text-right num border-r" style={{ borderColor: "var(--border-subtle)" }}>
                        {m.materialPrice || "—"}
                      </td>
                      <td>{m.reqDescription || <span className="no-print">—</span>}</td>
                      <td className="num">{m.reqQty || <span className="no-print">—</span>}</td>
                      <td>{m.reqSign || <span className="no-print">—</span>}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-6 pt-3 border-t text-sm" style={{ borderColor: "var(--border-subtle)" }}>
          <div>
            <span className="text-xs font-semibold block" style={{ color: "var(--fg-muted)" }}>
              Engineer Name
            </span>
            <span className="font-semibold">{card.engineerName || "—"}</span>
          </div>
          <div>
            <span className="text-xs font-semibold block" style={{ color: "var(--fg-muted)" }}>
              Technician Name
            </span>
            <span className="font-semibold">{card.technicianName || "—"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetaRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="py-1.5 flex justify-between gap-4">
      <dt className="text-xs font-semibold" style={{ color: "var(--fg-muted)" }}>
        {label}
      </dt>
      <dd className={mono ? "font-mono font-medium" : "font-medium"}>{value || "—"}</dd>
    </div>
  );
}
