export interface ActiveImportLeasePort {
  withActiveImportLease<T>(operation: () => Promise<T>): Promise<T>;
  withExclusiveImportLease<T>(operation: () => Promise<T>): Promise<T>;
}
