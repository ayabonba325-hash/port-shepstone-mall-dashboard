
import { supabase } from './supabase.js';
import './psm-access.js';

const MODULES = [
  'overview',
  'operations',
  'tenants',
  'leasing',
  'marketing',
  'events',
  'enquiries',
  'reports'
];

const ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'export'
];

let currentUser = null;
let currentRole = null;
let permissions = {};
let loaded = false;
let loading = null;

function denyAll() {
  currentUser = null;
  currentRole = null;
  permissions = {};
  loaded = false;
}

async function refresh() {
  if (loading) return loading;

  loading = (async () => {
    denyAll();

    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError) throw sessionError;

    const user = sessionData?.session?.user;
    if (!user) return false;

    const { data: profile, error: profileError } =
      await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', user.id)
        .maybeSingle();

    if (profileError) throw profileError;
    if (!profile) return false;

    const role = String(profile.role || '').toLowerCase();

    if (!['owner', 'manager', 'staff'].includes(role)) {
      return false;
    }

    let rows = [];

    if (role === 'staff') {
      const { data, error } = await supabase
        .from('user_module_permissions')
        .select(
          'module_key, can_view, can_create, can_edit, can_delete, can_export'
        )
        .eq('user_id', user.id);

      if (error) throw error;
      rows = data || [];
    }

    const map = {};

    for (const key of MODULES) {
      map[key] = {
        view: false,
        create: false,
        edit: false,
        delete: false,
        export: false
      };
    }

    for (const row of rows) {
      if (!MODULES.includes(row.module_key)) continue;

      map[row.module_key] = {
        view: row.can_view === true,
        create: row.can_create === true,
        edit: row.can_edit === true,
        delete: row.can_delete === true,
        export: row.can_export === true
      };
    }

    currentUser = {
      id: user.id,
      email: user.email || '',
      fullName: profile.full_name || ''
    };

    currentRole = role;
    permissions = map;
    loaded = true;

    return true;
  })();

  try {
    return await loading;
  } catch (error) {
    denyAll();
    console.error('PSM access check failed:', error);
    return false;
  } finally {
    loading = null;
  }
}

function can(moduleKey, action = 'view') {
  if (!loaded || !ACTIONS.includes(action)) return false;

  // Staff Register is a special management screen.
  if (moduleKey === 'staff') {
    if (currentRole === 'owner') return true;
    return currentRole === 'manager' && action === 'view';
  }

  if (!MODULES.includes(moduleKey)) return false;

  if (currentRole === 'owner') return true;

  if (currentRole === 'manager') {
    return true;
  }

  if (currentRole === 'staff') {
    return permissions[moduleKey]?.[action] === true;
  }

  return false;
}

function canView(moduleKey) {
  return can(moduleKey, 'view');
}

function getRole() {
  return currentRole;
}

function getUser() {
  return currentUser;
}

function getPermissions() {
  return JSON.parse(JSON.stringify(permissions));
}

function isLoaded() {
  return loaded;
}

async function signOut() {
  denyAll();
  await supabase.auth.signOut();
  window.location.href = './login.html';
}

window.PSMAccess = {
  refresh,
  can,
  canView,
  getRole,
  getUser,
  getPermissions,
  isLoaded,
  signOut
};

supabase.auth.onAuthStateChange(() => {
  setTimeout(() => {
    refresh();
  }, 0);
});

await refresh();
