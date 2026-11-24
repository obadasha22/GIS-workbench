export declare const TEST_DATABASE_NAME: "gis_test";
export declare const LOOPBACK_HOSTS: readonly string[];

/** Throws unless the URL points at the local test database on a loopback host. */
export declare function assertTestDbTarget(url: string | undefined): void;
