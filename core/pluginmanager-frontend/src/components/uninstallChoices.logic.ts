/**
 * The destructive choices of the uninstall dialog. Every dialog opens with
 * nothing destructive ticked: an uninstall keeps the plugin's database schema
 * and settings, so reinstalling the same plugin brings its data back. The user
 * opts in to deleting data per uninstall; a choice never carries over to the
 * next dialog.
 */
export interface UninstallChoices {
  deleteSchema: boolean;
  deleteConfigs: boolean;
  cascade: boolean;
}

export function initialUninstallChoices(): UninstallChoices {
  return { deleteSchema: false, deleteConfigs: false, cascade: false };
}
