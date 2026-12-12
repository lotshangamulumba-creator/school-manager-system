import { NextFunction, Request, Response } from 'express';
import { db } from './db.js';
import {
  getConfiguredLicensePublicKey,
  getLicenseStatus,
  LicenseStatus,
} from './licensing.js';

export type LicenseModule = 'finance';

type LicenseStatusProvider = () => LicenseStatus;

function currentLicenseStatus(): LicenseStatus {
  const data = db.getData();
  return getLicenseStatus(
    data.license,
    data.schoolId,
    data.establishmentName,
    getConfiguredLicensePublicKey()
  );
}

export function requireModule(
  moduleName: LicenseModule,
  getStatus: LicenseStatusProvider = currentLicenseStatus
) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const status = getStatus();
    if (status.state === 'active' && status.license?.modules.includes(moduleName)) {
      return next();
    }
    return res.status(402).json({
      code: 'LICENSE_MODULE_REQUIRED',
      module: moduleName,
      error: `Une licence active incluant le module ${moduleName} est nécessaire.`,
    });
  };
}
