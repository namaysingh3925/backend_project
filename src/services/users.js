import { refreshTokensRepo } from '../repositories/refreshTokens.js';
import { usersRepo } from '../repositories/users.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword } from '../utils/crypto.js';

const hasDependencies = (counts) => Object.values(counts).some((n) => n > 0);

async function getOrThrow(id) {
  const user = await usersRepo.findById(id);
  if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  return user;
}

export const usersService = {
  list: (query) =>
    usersRepo.list({
      search: query.search,
      role: query.role,
      isActive: query.is_active,
      sort: query.sort,
      order: query.order,
      page: query.page,
      limit: query.limit,
    }),

  get: getOrThrow,

  async create({ name, email, password, role, roll_number, is_active }) {
    return usersRepo.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role,
      rollNumber: roll_number ?? null,
      isActive: is_active ?? true,
    });
  },

  async update(actor, id, input) {
    const target = await getOrThrow(id);
    const roleChanges = input.role !== undefined && input.role !== target.role;

    if (id === actor.id && (roleChanges || input.is_active === false)) {
      throw ApiError.conflict(
        'You cannot change your own role or deactivate your own account',
        'CANNOT_MODIFY_SELF',
      );
    }

    if (roleChanges) {
      const counts = await usersRepo.dependencyCounts(id);
      if (hasDependencies(counts)) {
        throw ApiError.conflict(
          'The role cannot be changed while the user has courses, enrollments, assignments or submissions',
          'HAS_DEPENDENCIES',
          { dependencies: counts },
        );
      }
    }

    const updated = await usersRepo.update(id, {
      name: input.name,
      email: input.email,
      role: input.role,
      roll_number: input.roll_number,
      is_active: input.is_active,
      password_hash: input.password ? await hashPassword(input.password) : undefined,
    });

    // A new password or a deactivated account must end existing sessions.
    if (input.password || input.is_active === false) await refreshTokensRepo.revokeAllForUser(id);
    return updated;
  },

  async remove(actor, id) {
    if (id === actor.id) {
      throw ApiError.conflict('You cannot delete your own account', 'CANNOT_MODIFY_SELF');
    }
    await getOrThrow(id);

    const counts = await usersRepo.dependencyCounts(id);
    if (hasDependencies(counts)) {
      throw ApiError.conflict(
        'This user has related records. Deactivate the account instead of deleting it.',
        'HAS_DEPENDENCIES',
        { dependencies: counts },
      );
    }
    await usersRepo.remove(id);
  },
};
