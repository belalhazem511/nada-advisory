export type Block={id:string;type:string;hidden:boolean};
export type VisualData={copy:Record<string,string>;visualCopy:Record<string,string>;visualImages:Record<string,string>;layouts:Record<string,Block[]>;galleryPhotos:Record<string,string[]>;removedPhotos:Record<string,string[]>;restoredPages:Record<string,boolean>;media?:Record<string,string>};
