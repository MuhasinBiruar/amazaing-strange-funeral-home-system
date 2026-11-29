export interface AppErrorResponse {
  error: {
    code: string;
    message: string;
    details?: {
      field: string;
      message: string;
    }[];
  };
}

export * from './schemas/cte/case';
export * from './schemas/cte/dashboard';
export * from './schemas/cte/caseplan';
export * from './schemas/cte/casepreview';
export * from './schemas/cte/deletionlog';
export * from './schemas/cte/delivery';
export * from './schemas/cte/direct';
export * from './schemas/cte/expenselog';
export * from './schemas/cte/notification';
export * from './schemas/cte/financialdetail';
export * from './schemas/cte/financialsummary';
export * from './schemas/cte/lgucasedetail';
export * from './schemas/cte/lgusummary';
export * from './schemas/cte/lifeplancompanysummary';
export * from './schemas/cte/lifeplandetail';
export * from './schemas/cte/representative';
export * from './schemas/cte/staffdetail';
export * from './schemas/cte/uncontracteddeceased';
export * from './schemas/db/access';
export * from './schemas/db/auditlog';
export * from './schemas/db/burialrecord';
export * from './schemas/db/casketdelivery';
export * from './schemas/db/casketinventory';
export * from './schemas/db/coldstorage';
export * from './schemas/db/contract';
export * from './schemas/db/deceasedrecord';
export * from './schemas/db/deletion';
export * from './schemas/db/document';
export * from './schemas/db/expense';
export * from './schemas/db/formalindelivery';
export * from './schemas/db/formalininventory';
export * from './schemas/db/inventoryaudit';
export * from './schemas/db/formalinusage';
export * from './schemas/db/lgu';
export * from './schemas/db/lgucase';
export * from './schemas/db/lifeplan';
export * from './schemas/db/lifeplancompany';
export * from './schemas/db/package';
export * from './schemas/db/representative';
export * from './schemas/db/staff';
export * from './schemas/db/transaction';
export * from './schemas/db/officialreceipt';
