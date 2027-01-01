import logoFileUrl from './logo.png';

const logoIconAssets = import.meta.glob<string>('./logo-icon.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const logoUrl: string = logoFileUrl;
export const logoIconUrl: string | undefined =
  logoIconAssets['./logo-icon.png'];
export const LOGO_ASPECT = 858 / 347;
export const LOGO_INCLUDES_TEXT = true;
