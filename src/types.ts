export type Room = {
  floor: string;
  number: string;
  x: number;
  y: number;
  width: number;
  height: number;
  polygon?: [number, number][];
  area?: number;
  stewards?: string[];
  labels?: string[];
  notes?: string[];
};

/** Where a floor's image sits in plan units (the plan is 1200 x 800). */
export type ImageBox = { x: number; y: number; width: number; height: number };

export type Floor = {
  id: string;
  title: string;
  href: string;
  /** Placement of the image under the room outlines; defaults to the whole plan. */
  image?: ImageBox;
  spaces: { [number: string]: Room };
};

export type SpaceData = {
  floors: { [id: string]: Floor };
};

/** A steward or label as listed in config.json. */
export type Named = { id: string; title: string; href?: string; color?: string };

export type GitHubSettings = {
  /** "owner/repo" the GitHub App is installed on; users' changes become edits/<login> branches and pull requests there. */
  upstream: string;
  /** Path of space.json inside that repository. */
  path: string;
};

export type SolidSettings = {
  /** Identity providers offered at sign-in; any other can be typed in. */
  issuers: string[];
  /** Where the annotations file lives, relative to the root of the user's pod. */
  path: string;
};

export type Config = {
  stewards: { [id: string]: Named };
  labels?: { [id: string]: Named };
  github?: GitHubSettings;
  solid?: SolidSettings;
};
