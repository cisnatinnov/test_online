import access from '../../../config/hospitalAccess.json'

export const hospitalMenus = Object.entries(access).map(([key, resources]) => ({
  key,
  items: Object.entries(resources).map(([resource, roles]) => ({ resource, roles })),
}))
