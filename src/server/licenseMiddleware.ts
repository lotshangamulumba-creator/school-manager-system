import { NextFunction, Request, Response } from 'express';
import {
  getConfiguredLicensePublicKey,
  getLicenseStatus,
  LicenseStatus,
} from './licensing.js';

export type LicenseModule = 'finance';

type LicenseStatusProvider = () => LicenseStatus;

function respondWithStatus(status: LicenseStatus, moduleName: LicenseModule, res: Response, next: NextFunction) {
  if (status.state === 'active' && status.license?.modules.includes(moduleName)) {
    return next();
  }
  return res.status(402).json({
    code: 'LICENSE_MODULE_REQUIRED',
    module: moduleName,
    error: `Une licence active incluant le module ${moduleName} est nécessaire.`,
  });
}

async function currentLicenseStatus(): Promise<LicenseStatus> {
  const { db } = await import('./db.js');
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
  getStatus?: LicenseStatusProvider
) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (getStatus) return respondWithStatus(getStatus(), moduleName, res, next);
    void currentLicenseStatus()
      .then(status => respondWithStatus(status, moduleName, res, next))
      .catch(next);
  };
}
