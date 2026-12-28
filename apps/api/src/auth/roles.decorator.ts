import { SetMetadata } from '@nestjs/common';
import type { VtoRole } from './auth.types';
export const VTO_ROLES_KEY = 'vto:roles';
export const Roles = (...roles: VtoRole[]) => SetMetadata(VTO_ROLES_KEY, roles);
