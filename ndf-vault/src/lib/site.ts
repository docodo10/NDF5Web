import { getLang } from "./i18n";

/** The home page of the public site, in each language. */
const SITE_HOME = { en: "https://www.ndf5.com/", fr: "https://www.ndf5.com/index.fr.html" } as const;

/** Where the NDF5 mark leads: the site's home page, on its French side for whoever reads French. */
export const siteHome = (): string => SITE_HOME[getLang()];
