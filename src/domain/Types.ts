/**
 * Core types for the ToyChain blockchain implementation
 */

export type Hash = string;
export type Address = string;

/**
 * Transaction Input - references a previous transaction output
 */
export interface TxIn {
  txId: Hash;      // Transaction ID being spent
  index: number;   // Output index in that transaction
}

/**
 * Transaction Output - defines recipient and amount
 */
export interface TxOut {
  address: Address; // Recipient address
  amount: number;   // Amount to transfer
}

/**
 * Transaction - represents a transfer of value
 */
export interface Transaction {
  id: Hash;              // Unique transaction identifier
  inputs: TxIn[];        // Inputs being spent
  outputs: TxOut[];      // New outputs being created
  timestamp: number;     // When transaction was created
}

/**
 * Block Header - contains all critical block metadata
 */
export interface BlockHeader {
  index: number;         // Block height/position in chain
  timestamp: number;     // When block was created/validated
  prevHash: Hash;        // Hash of previous block (chain linkage)
  merkleRoot: Hash;      // Merkle root of all transactions
  difficulty: number;    // PoW difficulty (leading zero bits required)
  nonce: number;         // PoW nonce value
}

/**
 * Complete Block - header + transactions + computed hash
 */
export interface Block {
  header: BlockHeader;
  transactions: Transaction[];
  hash: Hash;            // This block's hash (computed from header + merkleRoot)
}

/**
 * Blockchain configuration
 */
export interface ChainConfig {
  targetBlockTime: number;    // Target time between blocks (seconds)
  difficultyRetargetBlocks: number; // Retarget difficulty every N blocks
  maxBlockSize: number;       // Maximum transactions per block
  blockReward: number;        // Mining reward amount
}

/**
 * UTXO (Unspent Transaction Output) for tracking spendable outputs
 */
export interface UTXO {
  txId: Hash;
  index: number;
  output: TxOut;
  blockIndex: number;    // Which block this UTXO was created in
}

/**
 * Mining result
 */
export interface MiningResult {
  nonce: number;
  hash: Hash;
  iterations: number;
  elapsedMs: number;
}

/**
 * Validation error types
 */
export interface ValidationError {
  type: 'INVALID_HASH' | 'INVALID_PREV_HASH' | 'INVALID_TIMESTAMP' | 
        'INVALID_DIFFICULTY' | 'INVALID_MERKLE' | 'INVALID_TRANSACTION';
  message: string;
  blockIndex?: number;
  txId?: Hash;
}