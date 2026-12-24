// Who can see which leads.
//   admin   - every lead
//   manager - every lead in their team
//   member  - leads in their team that are assigned to them or unassigned
const ROLES = ['admin', 'manager', 'member'];
const TEAMS = ['sales', 'accounts'];

export function isValidUser(user) {
  return ROLES.includes(user.role) && TEAMS.includes(user.team);
}

export function leadScope(user) {
  if (user.role === 'admin') return { where: '1 = 1', params: [] };
  if (user.role === 'manager') return { where: 'leads.team = ?', params: [user.team] };
  if (user.role === 'member') {
    return {
      where: 'leads.team = ? AND (leads.owner_id = ? OR leads.owner_id IS NULL)',
      params: [user.team, user.id],
    };
  }
  return { where: '0 = 1', params: [] };
}
