import type {
  CasePlan,
  Contract,
  ContractAmendment,
  DeceasedRecord,
  DocumentWithUrl,
  PackageWithCasket,
  Representative,
} from 'shared';
import { getCasePlan, getDeceasedRecord } from '@/services/deceasedRecordService';
import { getRepresentative } from '@/services/representativeService';
import {
  getContract,
  getContractAmendments,
} from '@/services/contractService';
import { getPackage } from '@/services/packageService';
import { getDocumentsByCase } from '@/services/documentService';

const BUSINESS_NAME = 'Villa Elisa Funeral Home';

export interface CasePrintData {
  caseid: number;
  deceased: DeceasedRecord;
  representative: Representative | null;
  plan: CasePlan | null;
  contract: Contract | null;
  pkg: PackageWithCasket | null;
  amendments: ContractAmendment[];
  documents: DocumentWithUrl[];
}

/** Everything the printout shows, fetched fresh so it matches what's saved. */
async function loadCasePrintData(
  caseid: number,
  representativeid: number | null,
  contractid: number | null,
): Promise<CasePrintData> {
  const [deceased, representative, plan, contract, amendments, documents] =
    await Promise.all([
      getDeceasedRecord(caseid),
      representativeid ? getRepresentative(representativeid) : null,
      getCasePlan(caseid).catch(() => null),
      contractid ? getContract(contractid) : null,
      contractid ? getContractAmendments(contractid) : [],
      getDocumentsByCase(caseid),
    ]);
  const pkg = contract
    ? await getPackage(contract.packageid).catch(() => null)
    : null;

  return {
    caseid,
    deceased,
    representative,
    plan,
    contract,
    pkg,
    amendments,
    documents,
  };
}

const joinName = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');

const date = (value: Date | string | null | undefined) =>
  value
    ? new Date(value).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '—';

const peso = (value: number | string | null | undefined) =>
  `PHP ${Number(value ?? 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/** E.g. "Nov 19, 2026", for table columns. */
const shortDate = (value: Date | string | null | undefined) =>
  value
    ? new Date(value).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';

const PLAN_LABELS = { Direct: 'Direct', Life: 'Life Plan', LGU: 'LGU' };

/**
 * Builds the case record and service contract as a printable A4 PDF and
 * opens it in a new tab (where it can be printed or saved). Falls back to
 * downloading it if the browser blocks the new tab.
 *
 * @param target A tab opened synchronously in the click handler, so popup
 * blockers allow it; the PDF is loaded into it once ready.
 */
export async function printCaseRecord(
  caseid: number,
  representativeid: number | null,
  contractid: number | null,
  target: Window | null,
) {
  const data = await loadCasePrintData(caseid, representativeid, contractid);
  const blob = await renderCasePdf(data);
  const url = URL.createObjectURL(blob);

  if (target && !target.closed) {
    target.location.href = url;
  } else {
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `case-${data.caseid}.pdf`;
    link.click();
  }
  // Keep the URL alive long enough for the tab to load it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The case record and service contract as an A4 PDF. */
export async function renderCasePdf(data: CasePrintData): Promise<Blob> {
  const { pdf, Document, Page, Text, View, StyleSheet } = await import(
    '@react-pdf/renderer'
  );
  const { deceased, representative, plan, contract, pkg, amendments } = data;

  const styles = StyleSheet.create({
    page: {
      paddingTop: 32,
      paddingBottom: 48,
      paddingHorizontal: 44,
      fontFamily: 'Helvetica',
      fontSize: 10,
      color: '#111827',
    },
    business: {
      fontSize: 15,
      fontFamily: 'Helvetica-Bold',
      textAlign: 'center',
    },
    title: {
      fontSize: 11,
      textAlign: 'center',
      marginTop: 4,
      letterSpacing: 1,
    },
    meta: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 14,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: '#111827',
      fontSize: 9,
      color: '#4b5563',
    },
    section: { marginTop: 10 },
    heading: {
      fontSize: 10,
      fontFamily: 'Helvetica-Bold',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingBottom: 3,
      marginBottom: 6,
      borderBottomWidth: 0.5,
      borderBottomColor: '#9ca3af',
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    field: { width: '50%', marginBottom: 4, paddingRight: 8 },
    fieldWide: { width: '100%', marginBottom: 4 },
    label: { fontSize: 8, color: '#6b7280', marginBottom: 1 },
    value: { fontSize: 10 },
    total: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
      paddingTop: 6,
      borderTopWidth: 1,
      borderTopColor: '#111827',
      fontFamily: 'Helvetica-Bold',
      fontSize: 11,
    },
    tableRow: {
      flexDirection: 'row',
      paddingVertical: 3,
      borderBottomWidth: 0.5,
      borderBottomColor: '#e5e7eb',
    },
    tableHead: { fontFamily: 'Helvetica-Bold', fontSize: 8, color: '#4b5563' },
    muted: { color: '#6b7280' },
    signatures: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 18,
      gap: 32,
    },
    signature: { flex: 1, alignItems: 'center' },
    signatureLine: {
      width: '100%',
      borderTopWidth: 1,
      borderTopColor: '#111827',
      marginTop: 30,
      paddingTop: 4,
      textAlign: 'center',
      fontSize: 9,
    },
    footer: {
      position: 'absolute',
      bottom: 24,
      left: 44,
      right: 44,
      flexDirection: 'row',
      justifyContent: 'space-between',
      fontSize: 8,
      color: '#9ca3af',
    },
  });

  const Field = ({
    label,
    value,
    wide,
  }: {
    label: string;
    value: string;
    wide?: boolean;
  }) => (
    <View style={wide ? styles.fieldWide : styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || '—'}</Text>
    </View>
  );

  const deceasedName = joinName(
    deceased.firstname,
    deceased.middlename,
    deceased.lastname,
  );
  const representativeName = representative
    ? joinName(
        representative.firstname,
        representative.middlename,
        representative.lastname,
      )
    : '';
  const printedOn = new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // Oldest first, as the agreement developed.
  // The physical copy's own entries are internal record-keeping, not part of
  // the agreement, so they're left off the printout.
  const changes = amendments
    .filter((a) => !a.description.startsWith('Physical copy'))
    .reverse();
  const submittedDocs = data.documents.filter((d) => d.filename !== null);
  const missingDocs = data.documents.filter((d) => d.filename === null);

  const pdfDocument = (
    <Document
      title={`Case ${data.caseid} - ${deceasedName}`}
      author={BUSINESS_NAME}
    >
      <Page size="A4" style={styles.page}>
        <Text style={styles.business}>{BUSINESS_NAME}</Text>
        <Text style={styles.title}>
          {contract ? 'CASE RECORD AND SERVICE CONTRACT' : 'CASE RECORD'}
        </Text>
        <View style={styles.meta}>
          <Text>Case No. {data.caseid}</Text>
          <Text>Opened {date(deceased.datecreated)}</Text>
          <Text>Printed {printedOn}</Text>
        </View>

        <View style={styles.section} wrap={false}>
          <Text style={styles.heading}>Deceased</Text>
          <View style={styles.grid}>
            <Field
              label="Name"
              value={`${deceasedName}${deceased.isunidentified ? ' (unidentified)' : ''}`}
            />
            <Field label="Date of death" value={date(deceased.dateofdeath)} />
            <Field
              label="Place of death"
              value={deceased.locationofdeath ?? ''}
            />
            <Field label="Cause of death" value={deceased.causeofdeath ?? ''} />
            <Field label="Type of death" value={deceased.typeofdeath ?? ''} />
            <Field label="Plan type" value={PLAN_LABELS[deceased.plantype]} />
          </View>
        </View>

        <View style={styles.section} wrap={false}>
          <Text style={styles.heading}>Representative</Text>
          {representative ? (
            <View style={styles.grid}>
              <Field label="Name" value={representativeName} />
              <Field
                label="Relationship"
                value={representative.relationship ?? ''}
              />
              <Field
                label="Contact number"
                value={representative.contactnumber}
              />
              <Field label="Address" value={representative.address ?? ''} />
            </View>
          ) : (
            <Text style={styles.muted}>No representative recorded.</Text>
          )}
        </View>

        {plan?.lifeplan && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.heading}>Life plan</Text>
            <View style={styles.grid}>
              <Field label="Company" value={plan.lifeplan.companyname ?? ''} />
              <Field label="Plan number" value={plan.lifeplan.plannumber ?? ''} />
              <Field
                label="Plan holder"
                value={plan.lifeplan.planholdername ?? ''}
              />
              <Field label="Plan amount" value={peso(plan.lifeplan.totalamount)} />
              <Field label="Expiry date" value={date(plan.lifeplan.expirydate)} />
              <Field
                label="Benefits"
                value={
                  plan.lifeplan.use_benefits
                    ? 'Uses the plan benefits'
                    : 'Upgraded above the plan amount'
                }
              />
            </View>
          </View>
        )}

        {plan?.lgucase && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.heading}>LGU assistance</Text>
            <View style={styles.grid}>
              <Field label="LGU" value={plan.lgucase.lguname ?? ''} />
              <Field
                label="Reimbursement"
                value={`${peso(plan.lgucase.reimbursementamount)} (${plan.lgucase.reimbursementstatus})`}
              />
              <Field
                label="Documents submitted"
                value={date(plan.lgucase.documentssubmitteddate)}
              />
              <Field
                label="Expected release"
                value={date(plan.lgucase.expectedreleasedate)}
              />
              <Field
                label="Actual release"
                value={date(plan.lgucase.actualreleasedate)}
              />
              {plan.lgucase.rejectionreason && (
                <Field
                  label="Rejection reason"
                  value={plan.lgucase.rejectionreason}
                  wide
                />
              )}
            </View>
          </View>
        )}

        {contract && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.heading}>Service contract</Text>
            <View style={styles.grid}>
              <Field
                label="Package"
                value={
                  pkg ? `${pkg.packagename} (${pkg.packagetype})` : '—'
                }
              />
              <Field label="Casket" value={pkg?.caskettype ?? ''} />
              <Field label="Contract made" value={date(contract.signeddate)} />
              <Field
                label="Burial deadline"
                value={date(contract.burialdatedeadline)}
              />
              <Field
                label="Embalming period"
                value={`${contract.embalmingperiod} day${contract.embalmingperiod === 1 ? '' : 's'}`}
              />
              <Field
                label="Inclusions"
                value={contract.inclusions ?? pkg?.inclusions ?? ''}
                wide
              />
            </View>
            <View style={styles.total}>
              <Text>Contract total</Text>
              <Text>{peso(contract.totalamount)}</Text>
            </View>
          </View>
        )}

        {contract && changes.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.heading}>Changes since the agreement</Text>
            <View style={styles.tableRow}>
              <Text style={[styles.tableHead, { width: '16%' }]}>Date</Text>
              <Text style={[styles.tableHead, { width: '46%' }]}>Change</Text>
              <Text
                style={[styles.tableHead, { width: '19%', textAlign: 'right' }]}
              >
                Amount
              </Text>
              <Text
                style={[styles.tableHead, { width: '19%', textAlign: 'right' }]}
              >
                New total
              </Text>
            </View>
            {changes.map((a) => (
              <View key={a.amendmentid} style={styles.tableRow} wrap={false}>
                <Text style={{ width: '16%' }}>{shortDate(a.createdat)}</Text>
                <Text style={{ width: '46%', paddingRight: 6 }}>
                  {a.description}
                  {a.createdby_name ? ` (${a.createdby_name})` : ''}
                </Text>
                <Text style={{ width: '19%', textAlign: 'right' }}>
                  {a.amountchange !== 0
                    ? `${a.amountchange > 0 ? '+' : '-'}${peso(Math.abs(a.amountchange))}`
                    : '—'}
                </Text>
                <Text style={{ width: '19%', textAlign: 'right' }}>
                  {a.amountchange !== 0 ? peso(a.newtotal) : '—'}
                </Text>
              </View>
            ))}
          </View>
        )}

        {data.documents.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.heading}>Documents</Text>
            {submittedDocs.map((d) => (
              <View key={d.documentid} style={styles.tableRow} wrap={false}>
                <Text style={{ width: '50%' }}>{d.documenttype}</Text>
                <Text style={{ width: '25%' }}>{shortDate(d.uploaddate)}</Text>
                <Text style={{ width: '25%', textTransform: 'capitalize' }}>
                  {d.verificationstatus}
                </Text>
              </View>
            ))}
            {missingDocs.length > 0 && (
              <Text style={[styles.muted, { marginTop: 4 }]}>
                Still needed: {missingDocs.map((d) => d.documenttype).join(', ')}
              </Text>
            )}
          </View>
        )}

        {contract && (
          <View style={styles.signatures} wrap={false}>
            <View style={styles.signature}>
              <Text style={styles.signatureLine}>
                {representativeName || 'Representative'}
                {'\n'}Signature over printed name / Date
              </Text>
            </View>
            <View style={styles.signature}>
              <Text style={styles.signatureLine}>
                For {BUSINESS_NAME}
                {'\n'}Signature over printed name / Date
              </Text>
            </View>
          </View>
        )}

        <View style={styles.footer} fixed>
          <Text>
            Case No. {data.caseid} · {deceasedName}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Page ${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );

  return pdf(pdfDocument).toBlob();
}
