import { SetMetadata } from '@nestjs/common';
import type { Permission } from '../types/permissions.js';

export const PERMISSIONS_KEY = 'oas:permissions';

export const RequirePermission = (first: Permission, ...rest: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, [first, ...rest]);
