-- Panel feedback (Nov 2026): rejection/void/deletion reasons, contract
-- signing and change history, life plan expiry, LGU reimbursement dates,
-- unidentified bodies and cold storage, multi-casket deliveries.
--
-- Additive only: new nullable columns and new tables. The one changed rule is
-- officialreceipt's UNIQUE (transactionid), relaxed to "one receipt that isn't
-- voided per payment", so a voided receipt's payment can be receipted again.
-- Safe to run more than once.

BEGIN;

-- Why a document was rejected (required when rejecting).
ALTER TABLE public.document
    ADD COLUMN IF NOT EXISTS rejectionreason text;

-- Why a record was moved to Deleted items.
ALTER TABLE public.deletion
    ADD COLUMN IF NOT EXISTS reason text;

-- Discontinued packages stay on old contracts but can't be picked anymore.
ALTER TABLE public.package
    ADD COLUMN IF NOT EXISTS discontinuedat timestamp with time zone,
    ADD COLUMN IF NOT EXISTS discontinuedreason text;

-- Voided official receipts are kept (their OR number stays used).
ALTER TABLE public.officialreceipt
    ADD COLUMN IF NOT EXISTS voidedat timestamp with time zone,
    ADD COLUMN IF NOT EXISTS voidedby text REFERENCES public.staff(id),
    ADD COLUMN IF NOT EXISTS voidreason text;
ALTER TABLE public.officialreceipt
    DROP CONSTRAINT IF EXISTS officialreceipt_transactionid_key;
CREATE UNIQUE INDEX IF NOT EXISTS officialreceipt_transactionid_active_key
    ON public.officialreceipt USING btree (transactionid)
    WHERE (voidedat IS NULL);

-- The signed physical copy: when it was signed and where it's filed.
ALTER TABLE public.contract
    ADD COLUMN IF NOT EXISTS physicalsigneddate date,
    ADD COLUMN IF NOT EXISTS physicalcopylocation character varying(255);

-- Every change to a contract after it was made, with its effect on the total.
CREATE TABLE IF NOT EXISTS public.contractamendment (
    amendmentid serial PRIMARY KEY,
    contractid integer NOT NULL REFERENCES public.contract(contractid),
    description text NOT NULL,
    amountchange numeric(12,2) DEFAULT 0 NOT NULL,
    previoustotal numeric(12,2) NOT NULL,
    newtotal numeric(12,2) NOT NULL,
    createdby text REFERENCES public.staff(id),
    createdat timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contractamendment_contractid
    ON public.contractamendment USING btree (contractid);

-- Life plans past their expiry date can't be used.
ALTER TABLE public.lifeplan
    ADD COLUMN IF NOT EXISTS expirydate date;

-- LGU standby-fund reimbursement lifecycle. The intake date is the case's
-- deceasedrecord.datecreated.
ALTER TABLE public.lgucase
    ADD COLUMN IF NOT EXISTS documentssubmitteddate date,
    ADD COLUMN IF NOT EXISTS expectedreleasedate date,
    ADD COLUMN IF NOT EXISTS actualreleasedate date,
    ADD COLUMN IF NOT EXISTS rejectionreason text;

-- Unidentified bodies.
ALTER TABLE public.deceasedrecord
    ADD COLUMN IF NOT EXISTS isunidentified boolean DEFAULT false NOT NULL;

-- Bodies kept in cold storage. A stay is open until it has an outcome.
CREATE TABLE IF NOT EXISTS public.coldstorage (
    storageid serial PRIMARY KEY,
    caseid integer NOT NULL REFERENCES public.deceasedrecord(caseid),
    startdate date DEFAULT CURRENT_DATE NOT NULL,
    -- Fixed when the stay starts, from the turnover-days setting then.
    turnoverdeadline date NOT NULL,
    enddate date,
    outcome text,
    notes text,
    CONSTRAINT coldstorage_outcome_check
        CHECK (outcome IN ('claimed', 'turned_over', 'buried')),
    CONSTRAINT coldstorage_end_check
        CHECK ((enddate IS NULL) = (outcome IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_coldstorage_caseid
    ON public.coldstorage USING btree (caseid);
-- One open stay per case.
CREATE UNIQUE INDEX IF NOT EXISTS coldstorage_caseid_open_key
    ON public.coldstorage USING btree (caseid)
    WHERE (enddate IS NULL);

-- Admin-editable settings.
CREATE TABLE IF NOT EXISTS public.appsetting (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updatedby text REFERENCES public.staff(id),
    updatedat timestamp with time zone DEFAULT now() NOT NULL
);
INSERT INTO public.appsetting (key, value)
VALUES ('coldstorage', '{"turnoverdays": 15, "capacity": 10}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Supplier delivery receipt / invoice number, shared by every casket line of
-- one delivery.
ALTER TABLE public.casketdelivery
    ADD COLUMN IF NOT EXISTS referenceno character varying(100);

COMMIT;
