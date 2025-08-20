/**
 * Chain validation utilities with detailed error reporting
 * Support for Requirement 2: Demonstrating immutability
 */

import { Blockchain } from './Blockchain';
import { ValidationError } from './Types';

/**
 * Comprehensive chain validation with detailed reporting
 */
export function validateChainWithDetails(blockchain: Blockchain): {
  isValid: boolean;
  errors: ValidationError[];
  summary: string;
} {
  const errors = blockchain.validateChain();
  const isValid = errors.length === 0;
  
  let summary = '';
  
  if (isValid) {
    summary = [
      '✅ Blockchain Validation PASSED',
      `📊 Validated ${blockchain.getLength()} blocks`,
      '🔗 All cryptographic links intact',
      '⏰ All timestamps in proper order',
      '🌱 Merkle roots verified',
      '🔐 All block hashes valid'
    ].join('\n');
  } else {
    const errorsByType = groupErrorsByType(errors);
    
    summary = [
      '❌ Blockchain Validation FAILED',
      `🚨 Found ${errors.length} error(s) across ${blockchain.getLength()} blocks`,
      '',
      ...Object.entries(errorsByType).map(([type, errs]) => 
        `${getErrorIcon(type)} ${type}: ${errs.length} error(s)`
      ),
      '',
      '🔍 First Error Details:',
      `   Block ${errors[0].blockIndex}: ${errors[0].message}`
    ].join('\n');
  }
  
  return { isValid, errors, summary };
}

/**
 * Group validation errors by type for reporting
 */
function groupErrorsByType(errors: ValidationError[]): Record<string, ValidationError[]> {
  return errors.reduce((groups, error) => {
    const type = error.type;
    if (!groups[type]) {
      groups[type] = [];
    }
    groups[type].push(error);
    return groups;
  }, {} as Record<string, ValidationError[]>);
}

/**
 * Get appropriate icon for error type
 */
function getErrorIcon(errorType: string): string {
  switch (errorType) {
    case 'INVALID_HASH': return '🔐';
    case 'INVALID_PREV_HASH': return '🔗';
    case 'INVALID_TIMESTAMP': return '⏰';
    case 'INVALID_MERKLE': return '🌱';
    case 'INVALID_TRANSACTION': return '💰';
    case 'INVALID_DIFFICULTY': return '⛏️';
    default: return '❓';
  }
}

/**
 * Generate detailed validation report
 */
export function generateValidationReport(blockchain: Blockchain): string {
  const { isValid, errors, summary } = validateChainWithDetails(blockchain);
  
  const report = [
    '='.repeat(60),
    '🔍 BLOCKCHAIN VALIDATION REPORT',
    '='.repeat(60),
    '',
    summary,
    ''
  ];
  
  if (!isValid && errors.length > 0) {
    report.push('📋 DETAILED ERROR LIST:');
    report.push('-'.repeat(40));
    
    errors.forEach((error, index) => {
      report.push(`${index + 1}. Block ${error.blockIndex || '?'}: ${error.message}`);
    });
    
    report.push('');
    report.push('💡 EXPLANATION:');
    report.push('-'.repeat(40));
    report.push('When blockchain data is tampered with, it breaks the cryptographic');
    report.push('chain of trust. Each block\'s hash depends on all its contents,');
    report.push('and each subsequent block references the previous block\'s hash.');
    report.push('This creates an immutable record - any change to historical data');
    report.push('is immediately detectable through hash verification.');
  }
  
  report.push('');
  report.push('='.repeat(60));
  
  return report.join('\n');
}

/**
 * Quick validation check with simple result
 */
export function quickValidate(blockchain: Blockchain): { valid: boolean; message: string } {
  const errors = blockchain.validateChain();
  
  if (errors.length === 0) {
    return {
      valid: true,
      message: `✅ Chain valid: ${blockchain.getLength()} blocks verified`
    };
  } else {
    return {
      valid: false,
      message: `❌ Chain invalid: ${errors.length} errors found, first error at block ${errors[0].blockIndex}`
    };
  }
}

/**
 * Demonstrate immutability by showing before/after validation
 */
export function demonstrateImmutability(
  blockchain: Blockchain,
  blockIndex: number,
  field: string,
  newValue: any
): {
  beforeValidation: string;
  afterValidation: string;
  tamperingSuccess: boolean;
} {
  // Validate before tampering
  const beforeResult = quickValidate(blockchain);
  const beforeValidation = beforeResult.message;
  
  // Attempt tampering
  const tamperingSuccess = blockchain.tamperWithBlock(blockIndex, field, newValue);
  
  // Validate after tampering
  const afterResult = quickValidate(blockchain);
  const afterValidation = afterResult.message;
  
  return {
    beforeValidation,
    afterValidation,
    tamperingSuccess
  };
}